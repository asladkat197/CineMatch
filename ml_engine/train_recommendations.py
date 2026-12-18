"""Train + evaluate popularity / content / collaborative / hybrid models, then write top-N hybrid recs to MySQL.
Usage: python train_recommendations.py   (env CONTENT_WEIGHT=0.5, TOP_N=20, K=10)"""
import os, datetime, numpy as np, pandas as pd, joblib
from scipy.sparse import csr_matrix
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity
from sklearn.decomposition import TruncatedSVD
from common import conn
WC = float(os.getenv('CONTENT_WEIGHT', 0.5)); WCF = 1 - WC; K = int(os.getenv('K', 10)); TOPN = int(os.getenv('TOP_N', 20))

def mm(A):  # row-wise min-max to [0,1] so content and CF scores are comparable
    lo, hi = A.min(1, keepdims=True), A.max(1, keepdims=True)
    return (A - lo) / np.where(hi - lo == 0, 1, hi - lo)

def score_matrices(M, X):
    mask = M > 0
    content = cosine_similarity(csr_matrix((M >= 4).astype(float)) @ X, X)       # user profile = liked movies' TF-IDF
    mean = M.sum(1) / np.maximum(mask.sum(1), 1)
    C = (M - mean[:, None]) * mask
    svd = TruncatedSVD(n_components=min(30, min(M.shape) - 1), random_state=42)  # latent-factor CF, handles sparsity
    cf = svd.fit_transform(C) @ svd.components_ + mean[:, None]
    cnt = mask.sum(0); pop = np.tile(cnt / max(cnt.max(), 1), (M.shape[0], 1))
    content, cf = mm(content), mm(cf)
    return {'popularity': pop, 'content': content, 'collaborative': cf, 'hybrid': WC * content + WCF * cf}, svd

def topk(S, M, k):
    S = np.where(M > 0, -np.inf, S)  # exclude already-rated
    idx = np.argpartition(-S, k, axis=1)[:, :k]
    return np.take_along_axis(idx, np.argsort(-np.take_along_axis(S, idx, 1), 1), 1)

def evaluate(S, Mtr, test, k):
    rec = topk(S, Mtr, k); P, R, N, seen = [], [], [], set()
    disc = 1 / np.log2(np.arange(2, k + 2))
    for u, rel in test.items():
        hit = np.array([m in rel for m in rec[u]]); seen.update(rec[u].tolist())
        P.append(hit.sum() / k); R.append(hit.sum() / len(rel))
        N.append((hit * disc).sum() / disc[:min(len(rel), k)].sum())
    return dict(precision=np.mean(P), recall=np.mean(R), ndcg=np.mean(N), coverage=len(seen) / Mtr.shape[1])

def main():
    db = conn()
    mv = pd.read_sql('SELECT m.movie_id,m.title,CONCAT_WS(" ",m.title,m.overview,GROUP_CONCAT(g.genre_name SEPARATOR " ")) txt FROM movies m '
                     'LEFT JOIN movie_genres mg USING(movie_id) LEFT JOIN genres g USING(genre_id) GROUP BY m.movie_id', db).drop_duplicates('movie_id')
    rt = pd.read_sql('SELECT user_id,movie_id,rating,UNIX_TIMESTAMP(created_at) ts FROM ratings', db).dropna().drop_duplicates(['user_id','movie_id'])
    mids, uids = mv.movie_id.tolist(), sorted(rt.user_id.unique()); mi = {m: i for i, m in enumerate(mids)}; ui = {u: i for i, u in enumerate(uids)}
    X = TfidfVectorizer(stop_words='english', max_features=5000).fit_transform(mv.txt.fillna('').str.lower())
    def mat(df):
        M = np.zeros((len(uids), len(mids)))
        for u, m, r in zip(df.user_id, df.movie_id, df.rating):
            if m in mi: M[ui[u], mi[m]] = r
        return M
    # Temporal per-user split: last 20% of each user's ratings held out (no leakage: models see train only)
    rt['pct'] = rt.groupby('user_id')['ts'].rank(pct=True, method='first'); n = rt.groupby('user_id')['ts'].transform('size')
    tr, te = rt[(rt.pct <= 0.8) | (n < 5)], rt[(rt.pct > 0.8) & (n >= 5) & (rt.rating >= 4)]
    test = {ui[u]: {mi[m] for m in g.movie_id if m in mi} for u, g in te.groupby('user_id')}; test = {u: s for u, s in test.items() if s}
    Mtr = mat(tr); S, _ = score_matrices(Mtr, X)
    version = datetime.datetime.utcnow().strftime('v%Y%m%d%H%M%S'); cur = db.cursor(); res = {}
    for name in S:
        res[name] = evaluate(S[name], Mtr, test, K)
        print(f"{name:14s} P@{K}={res[name]['precision']:.4f} R@{K}={res[name]['recall']:.4f} NDCG@{K}={res[name]['ndcg']:.4f} Cov={res[name]['coverage']:.4f}")
        cur.execute('INSERT INTO model_runs(model_version,algorithm,precision_at_k,recall_at_k,ndcg_at_k,coverage,status) VALUES(%s,%s,%s,%s,%s,%s,"completed")',
                    (version, name, res[name]['precision'], res[name]['recall'], res[name]['ndcg'], res[name]['coverage']))
    # Refit on ALL ratings for production recommendations
    Mall = mat(rt); S, svd = score_matrices(Mall, X); top = topk(S['hybrid'], Mall, TOPN); rows = []
    for u in range(len(uids)):
        for rank, m in enumerate(top[u], 1):
            rows.append((uids[u], mids[m], float(S['content'][u, m]), float(S['collaborative'][u, m]), float(S['hybrid'][u, m]), rank, version))
    cur.execute('DELETE FROM recommendations')
    rows = [
    (
        int(user_id),
        int(movie_id),
        float(content_score),
        float(collaborative_score),
        float(hybrid_score),
        int(recommendation_rank),
        str(model_version)
    )
    for user_id, movie_id, content_score, collaborative_score,
        hybrid_score, recommendation_rank, model_version in rows
]
    cur.executemany('INSERT INTO recommendations(user_id,movie_id,content_score,collaborative_score,hybrid_score,recommendation_rank,model_version) VALUES(%s,%s,%s,%s,%s,%s,%s)', rows)
    db.commit(); os.makedirs('artifacts', exist_ok=True); joblib.dump({'svd': svd, 'version': version, 'weights': (WC, WCF)}, f'artifacts/{version}.joblib')
    print('Saved', len(rows), 'recommendations, version', version)
if __name__ == '__main__': main()

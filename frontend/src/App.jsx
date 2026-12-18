
import { useEffect, useState, createContext, useContext } from 'react';
import {
  Routes,
  Route,
  Link,
  Navigate,
  useNavigate,
  useParams
} from 'react-router-dom';
import axios from 'axios';
import { Film, Star, Bookmark } from 'lucide-react';

const api = axios.create({ baseURL: '/api' });

api.interceptors.request.use(config => {
  const token = localStorage.getItem('token');
  if (token) config.headers.Authorization = 'Bearer ' + token;
  return config;
});

const Auth = createContext();
const useAuth = () => useContext(Auth);
const err = e => e.response?.data?.error || 'Something went wrong';

const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p/w500';

function MoviePoster({ path, title, className = '' }) {
  const [imageFailed, setImageFailed] = useState(false);

  return (
    <div className={`poster ${className}`}>
      {path && !imageFailed ? (
        <img
          src={`${TMDB_IMAGE_BASE}${path}`}
          alt={`${title} poster`}
          loading="lazy"
          onError={() => setImageFailed(true)}
        />
      ) : (
        <div className="poster-placeholder">
          <Film size={34} />
          <span>{title}</span>
        </div>
      )}
    </div>
  );
}

function MovieCard({ m, onWatch }) {
  return (
    <div className="card">
      <Link to={`/movie/${m.movie_id}`}>
        <MoviePoster path={m.poster_path} title={m.title} />
      </Link>

      <div className="info">
        <b>{m.title}</b>

        <div className="mut">
          {m.release_date?.slice(0, 4) || 'Year unavailable'}
          {' · '}
          {m.genres?.split(',').slice(0, 2).join(', ')}
        </div>

        <div className="rating">
          <Star size={12} />
          {' '}
          {Number(m.average_rating || 0).toFixed(1)}
        </div>

        {m.hybrid_score != null && (
          <div className="mut recommendation-info">
            #{m.recommendation_rank}
            {' · '}
            Score {Number(m.hybrid_score).toFixed(2)}
            <br />
            Content: {Number(m.content_score).toFixed(2)}
            {' · '}
            CF: {Number(m.collaborative_score).toFixed(2)}
            <br />
            {m.reason}
          </div>
        )}

        {onWatch && (
          <button
            className="ghost watch-button"
            onClick={() => onWatch(m.movie_id)}
          >
            <Bookmark size={12} />
            {' '}
            Watchlist
          </button>
        )}
      </div>
    </div>
  );
}

function Grid({ items = [], onWatch }) {
  return items.length ? (
    <div className="grid">
      {items.map(movie => (
        <MovieCard
          key={movie.movie_id}
          m={movie}
          onWatch={onWatch}
        />
      ))}
    </div>
  ) : (
    <p className="mut">Nothing here yet.</p>
  );
}

function Spinner() {
  return <p className="mut">Loading...</p>;
}

function Login({ register }) {
  const { login } = useAuth();
  const nav = useNavigate();

  const [form, setForm] = useState({
    name: '',
    email: '',
    password: ''
  });

  const [error, setError] = useState('');

  const submit = async event => {
    event.preventDefault();

    try {
      const { data } = await api.post(
        register ? '/auth/register' : '/auth/login',
        form
      );

      login(data);
      nav('/');
    } catch (e) {
      setError(err(e));
    }
  };

  return (
    <form onSubmit={submit}>
      <h2>{register ? 'Create account' : 'Welcome back'}</h2>

      {register && (
        <input
          placeholder="Name"
          value={form.name}
          onChange={e =>
            setForm({ ...form, name: e.target.value })
          }
          required
        />
      )}

      <input
        placeholder="Email"
        type="email"
        value={form.email}
        onChange={e =>
          setForm({ ...form, email: e.target.value })
        }
        required
      />

      <input
        type="password"
        placeholder="Password (8+ chars)"
        value={form.password}
        onChange={e =>
          setForm({ ...form, password: e.target.value })
        }
        required
      />

      {error && <span className="err">{error}</span>}

      <button type="submit">
        {register ? 'Sign up' : 'Log in'}
      </button>

      <Link
        to={register ? '/login' : '/register'}
        className="mut"
      >
        {register
          ? 'Have an account? Log in'
          : 'New here? Register'}
      </Link>
    </form>
  );
}

function Home({ toast }) {
  const { user } = useAuth();

  const [query, setQuery] = useState('');
  const [genre, setGenre] = useState('');
  const [genres, setGenres] = useState([]);
  const [movies, setMovies] = useState(null);
  const [recommendations, setRecommendations] = useState(null);
  const [popular, setPopular] = useState([]);

  useEffect(() => {
    api.get('/movies/genres')
      .then(response => setGenres(response.data))
      .catch(() => {});

    api.get('/recommendations/popular')
      .then(response => setPopular(response.data))
      .catch(() => {});

    if (user) {
      api.get('/recommendations')
        .then(response => setRecommendations(response.data))
        .catch(() => setRecommendations(null));
    } else {
      setRecommendations(null);
    }
  }, [user]);

  useEffect(() => {
    let active = true;

    setMovies(null);

    api.get('/movies', {
      params: {
        q: query,
        genre,
        limit: 24
      }
    })
      .then(response => {
        if (active) setMovies(response.data.results || []);
      })
      .catch(() => {
        if (active) setMovies([]);
      });

    return () => {
      active = false;
    };
  }, [query, genre]);

  const watch = id => {
    api.post('/watchlist/' + id)
      .then(() => toast('Added to watchlist'))
      .catch(e => toast(err(e)));
  };

  return (
    <main>
      <div className="bar">
        <input
          placeholder="Search movies..."
          value={query}
          onChange={e => setQuery(e.target.value)}
        />

        <select
          value={genre}
          onChange={e => setGenre(e.target.value)}
        >
          <option value="">All genres</option>

          {genres.map(item => (
            <option
              key={item.genre_id}
              value={item.genre_id}
            >
              {item.genre_name}
            </option>
          ))}
        </select>
      </div>

      {user && recommendations && (
        <>
          <h2>
            Recommended for you
            {' '}
            <span className="mut">
              ({recommendations.source})
            </span>
          </h2>

          <Grid
            items={recommendations.results || []}
            onWatch={watch}
          />
        </>
      )}

      <h2>Popular Movies</h2>
      <Grid items={popular} onWatch={watch} />

      <h2>Browse Movies</h2>

      {movies !== null ? (
        <Grid items={movies} onWatch={watch} />
      ) : (
        <Spinner />
      )}
    </main>
  );
}

function Movie({ toast }) {
  const { id } = useParams();
  const { user } = useAuth();

  const [movie, setMovie] = useState(null);
  const [similarMovies, setSimilarMovies] = useState([]);

  useEffect(() => {
    setMovie(null);

    api.get('/movies/' + id)
      .then(response => setMovie(response.data))
      .catch(() => setMovie({ error: true }));

    api.get('/recommendations/similar/' + id)
      .then(response => setSimilarMovies(response.data))
      .catch(() => setSimilarMovies([]));
  }, [id]);

  const rate = value => {
    api.post('/ratings', {
      movieId: id,
      rating: value
    })
      .then(() => toast('Rated ' + value))
      .catch(e => toast(err(e)));
  };

  if (!movie) {
    return <main><Spinner /></main>;
  }

  if (movie.error) {
    return <main><p className="err">Movie could not be loaded.</p></main>;
  }

  return (
    <main>
      <div className="movie-detail">
        <MoviePoster
          path={movie.poster_path}
          title={movie.title}
          className="detail-poster"
        />

        <div className="movie-detail-info">
          <h1>{movie.title}</h1>

          <p className="mut">
            {movie.release_date?.slice(0, 4) || 'Year unavailable'}
            {' · '}
            {movie.genres}
            {' · '}
            Average rating: {Number(movie.average_rating || 0).toFixed(2)}
          </p>

          <p>{movie.overview || 'No description available.'}</p>

          {movie.runtime > 0 && (
            <p className="mut">{movie.runtime} minutes</p>
          )}

          {user ? (
            <div className="bar">
              {[1, 2, 3, 4, 5].map(value => (
                <button
                  key={value}
                  className="ghost"
                  onClick={() => rate(value)}
                >
                  {value}★
                </button>
              ))}

              <button
                onClick={() =>
                  api.post('/watchlist/' + id)
                    .then(() => toast('Added to watchlist'))
                    .catch(e => toast(err(e)))
                }
              >
                Add to watchlist
              </button>
            </div>
          ) : (
            <Link to="/login">Log in to rate this movie</Link>
          )}
        </div>
      </div>

      <h2>Similar Movies</h2>
      <Grid items={similarMovies} />
    </main>
  );
}

function Watchlist({ toast }) {
  const [items, setItems] = useState(null);

  const load = () => {
    api.get('/watchlist')
      .then(response => setItems(response.data))
      .catch(() => setItems([]));
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <main>
      <h2>Your Watchlist</h2>

      {items ? (
        <>
          <Grid items={items} />

          <div className="watchlist-remove-list">
            {items.map(movie => (
              <button
                key={movie.movie_id}
                className="ghost"
                onClick={() =>
                  api.delete('/watchlist/' + movie.movie_id)
                    .then(() => {
                      toast('Removed from watchlist');
                      load();
                    })
                    .catch(e => toast(err(e)))
                }
              >
                Remove {movie.title}
              </button>
            ))}
          </div>
        </>
      ) : (
        <Spinner />
      )}
    </main>
  );
}

export default function App() {
  const [user, setUser] = useState(() =>
    JSON.parse(localStorage.getItem('user') || 'null')
  );

  const [message, setMessage] = useState('');

  const login = data => {
    localStorage.setItem('token', data.token);
    localStorage.setItem('user', JSON.stringify(data.user));
    setUser(data.user);
  };

  const logout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setUser(null);
  };

  const toast = text => {
    setMessage(text);
    setTimeout(() => setMessage(''), 2500);
  };

  const guard = element =>
    user ? element : <Navigate to="/login" />;

  return (
    <Auth.Provider value={{ user, login }}>
      <nav>
        <b><Film size={20} /> CineMatch</b>

        <Link to="/">Home</Link>

        {user ? (
          <>
            <Link to="/watchlist">Watchlist</Link>
            <span className="mut">{user.name}</span>
            <button className="ghost" onClick={logout}>
              Logout
            </button>
          </>
        ) : (
          <>
            <Link to="/login">Login</Link>
            <Link to="/register">Register</Link>
          </>
        )}
      </nav>

      <Routes>
        <Route path="/" element={<Home toast={toast} />} />
        <Route path="/movie/:id" element={<Movie toast={toast} />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Login register />} />
        <Route
          path="/watchlist"
          element={guard(<Watchlist toast={toast} />)}
        />
      </Routes>

      {message && <div className="toast">{message}</div>}
    </Auth.Provider>
  );
}

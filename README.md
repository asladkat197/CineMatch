
# 🎬 CineMatch – Hybrid Movie Recommendation System

CineMatch is a full-stack movie recommendation platform that helps users discover movies based on their preferences, interests, and rating patterns.

The system combines **Content-Based Filtering** and **Collaborative Filtering** using Machine Learning techniques to generate personalized movie recommendations.

## 🚀 Features

- User registration and secure login
- Browse and search movies
- Movie details, genres, ratings, and posters
- Personalized movie recommendations
- Content-based movie recommendations
- Collaborative filtering based on user-rating patterns
- Hybrid recommendation approach
- Similar movie suggestions
- Add and manage a personal watchlist
- Rate movies and improve recommendations

## 🧠 Machine Learning Approach

CineMatch implements multiple recommendation techniques:

- **Content-Based Filtering:** Uses movie information such as genres, tags, and features to identify similar movies.
- **Collaborative Filtering:** Uses user-movie rating patterns to identify preferences and recommend relevant movies.
- **Hybrid Recommendation:** Combines content-based and collaborative recommendation scores.

### Algorithms and Techniques

- TF-IDF Vectorization
- Cosine Similarity
- Truncated Singular Value Decomposition (Truncated SVD)
- Hybrid Recommendation Scoring
- Data Preprocessing and Feature Extraction

## 🛠️ Tech Stack

| Component | Technologies |
|---|---|
| Frontend | React, JavaScript, HTML, CSS |
| Backend | Node.js, Express.js |
| Database | MySQL |
| Machine Learning | Python, Pandas, NumPy, Scikit-learn |
| Recommendation Techniques | TF-IDF, Cosine Similarity, Truncated SVD |
| Movie Data | MovieLens Dataset |
| Movie Posters and Details | TMDB API |

## 🏗️ System Architecture

1. React frontend provides the user interface.
2. Node.js and Express handle API requests and application logic.
3. MySQL stores movie information, users, ratings, and watchlists.
4. Python-based ML scripts process movie and rating data.
5. The recommendation engine generates and stores recommendation results.
6. The backend serves recommendation results to the frontend.

## 📂 Project Structure

```text
CineMatch/
│
├── frontend/
│   └── src/
│
├── backend/
│   ├── server.js
│   ├── enrich_tmdb.js
│   └── .env.example
│
├── ml_engine/
│   ├── common.py
│   ├── import_movielens.py
│   ├── train_recommendations.py
│   └── requirements.txt
│
├── README.md
└── .gitignore
```

## ⚙️ Setup and Installation

### 1. Clone the repository

```bash
git clone https://github.com/YOUR-USERNAME/CineMatch.git
cd CineMatch
```

### 2. Backend setup

```bash
cd backend
npm install
```

Create a `.env` file using `.env.example` and configure your MySQL credentials and TMDB token.

Start the backend:

```bash
npm start
```

### 3. Frontend setup

Open another terminal:

```bash
cd frontend
npm install
npm run dev
```

### 4. Machine Learning setup

Open another terminal:

```bash
cd ml_engine
python -m venv .venv
```

Activate the virtual environment on Windows:

```bash
.venv\Scripts\activate
```

Install dependencies:

```bash
pip install -r requirements.txt
```

Configure the database connection through the backend `.env` file.

Import the MovieLens dataset:

```bash
python import_movielens.py
```

Train the recommendation models:

```bash
python train_recommendations.py
```

## 📊 Dataset

CineMatch uses the MovieLens dataset for movie metadata, genres, tags, and user ratings.

Movie posters and additional movie information are retrieved through The Movie Database (TMDB) API.

## 🔮 Future Enhancements

- Improve hybrid recommendation accuracy
- Add advanced recommendation evaluation
- Enhance user preference modelling
- Add movie filtering and sorting options
- Deploy the application online

## 👨‍💻 Author

Developed as a full-stack Machine Learning project.

## 📜 Acknowledgements

- MovieLens Dataset – GroupLens
- TMDB API – The Movie Database

This product uses the TMDB API but is not endorsed or certified by TMDB.

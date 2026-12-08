from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from api.navigation import router as navigation_router
from api.routes import router


app = FastAPI(
    title="Smart Emergency Corridor",
    description=(
        "Emergency Route Optimization "
        "using A* and Variational Quantum Classifier"
    ),
    version="1.0.0"
)


app.add_middleware(
    CORSMiddleware,

    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173"
    ],
    allow_origin_regex=r"https?://(localhost|127\.0\.0\.1)(:\d+)?$",

    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"]
)


app.include_router(router)
app.include_router(navigation_router)


@app.get("/")
def home():

    return {
        "project": "Smart Emergency Corridor",
        "message": "Backend is working successfully",
        "status": "success"
    }
# Import FastAPI, the tool we use to build our web API.
import os
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.exceptions import RequestValidationError
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.responses import JSONResponse

from app.banking_api import router as banking_router
from app.simplefin_api import router as simplefin_router

load_dotenv(Path(__file__).resolve().parents[1] / '.env')

# Create the API app. Its title and version appear in the API documentation.
 app = FastAPI(
    title="Our Finance API",
    version="0.1.0",
    description="API for Our Finance household banking connections.",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in os.getenv(
        'CORS_ORIGINS', 'http://localhost:8081,http://127.0.0.1:8081',
    ).split(',') if origin.strip()],
    allow_methods=['GET', 'POST'],
    allow_headers=['Authorization', 'Content-Type'],
)
app.include_router(banking_router)
app.include_router(simplefin_router)


@app.exception_handler(RequestValidationError)
async def safe_validation_error(request, error):
    # Default validation errors can echo rejected request values, including tokens.
    if request.url.path.startswith('/api/v1/banking/simplefin/'):
        return JSONResponse(status_code=422, content={'detail': 'Invalid SimpleFIN request fields.'})
    return await request_validation_exception_handler(request, error)


# The @app.get line tells FastAPI to run health() when the browser
# sends a GET request to /api/v1/health.
# The return type dict[str, str] means the dictionary's keys and values are text.
@app.get("/api/v1/health")
def health() -> dict[str, str]:
    # Return a dictionary. FastAPI converts it to JSON for the browser.
    return {"status": "ok"}

# Import FastAPI, the tool we use to build our web API.
from fastapi import FastAPI

# Create the API app. Its title and version appear in the API documentation.
app = FastAPI(title="Our Finance API", version="0.1.0")


# The @app.get line tells FastAPI to run health() when the browser
# sends a GET request to /api/v1/health.
# The return type dict[str, str] means the dictionary's keys and values are text.
@app.get("/api/v1/health")
def health() -> dict[str, str]:
    # Return a dictionary. FastAPI converts it to JSON for the browser.
    return {"status": "ok"}

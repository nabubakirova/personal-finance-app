# Import a tool that can send requests directly to the app during a test.
from fastapi.testclient import TestClient

# Import the app we created in main.py.
from app.main import app


# Define a test. Pytest finds it because the function name starts with test_.
def test_health_returns_ok():
    # Open a test client. Python closes it when the indented block ends.
    with TestClient(app) as client:
        # Send a GET request to the health endpoint and save the response.
        response = client.get("/api/v1/health")

    # Check that the HTTP status is 200, which means the request succeeded.
    assert response.status_code == 200
    # Read the JSON response and check that it matches what we expect.
    assert response.json() == {"status": "ok"}

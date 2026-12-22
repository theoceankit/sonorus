"""What an agent sends to be let in to /mcp: the key of the test's own settings."""


def key_header() -> dict:
    from app.api.dependencies import get_app_settings
    from app.api.main import app
    return {"Authorization": f"Bearer {app.dependency_overrides[get_app_settings]().make_mcp_key()}"}

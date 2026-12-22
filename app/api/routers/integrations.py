"""Integrations: the switch of the MCP server (app/mcp/) and its key. Both take
effect on the next request to /mcp; the backend is not restarted."""
from fastapi import APIRouter, Depends, HTTPException

from app.api.dependencies import get_app_settings
from app.api.schemas import McpSettings, McpSwitch
from app.services.app_settings import AppSettings, MCP_ENABLED

router = APIRouter(prefix="/integrations", tags=["integrations"])


def _mcp(settings: AppSettings) -> McpSettings:
    enabled = settings.get_bool(MCP_ENABLED)
    # Made here too: a server switched on before there were keys has none yet.
    return McpSettings(enabled=enabled, key=settings.make_mcp_key() if enabled else None)


@router.get("/mcp", response_model=McpSettings)
def get_mcp(settings: AppSettings = Depends(get_app_settings)):
    return _mcp(settings)


@router.put("/mcp", response_model=McpSettings)
def set_mcp(body: McpSwitch, settings: AppSettings = Depends(get_app_settings)):
    settings.set_bool(MCP_ENABLED, body.enabled)
    return _mcp(settings)


@router.post("/mcp/key", response_model=McpSettings)
def replace_mcp_key(settings: AppSettings = Depends(get_app_settings)):
    if not settings.get_bool(MCP_ENABLED):
        raise HTTPException(status_code=409, detail="The MCP server is off")
    settings.make_mcp_key(replace=True)
    return _mcp(settings)

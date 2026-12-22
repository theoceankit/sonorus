from fastapi import APIRouter, Depends, HTTPException

from app.api.dependencies import get_storage_service
from app.api.refusals import Refusal
from app.api.schemas import Folder, FolderCreateRequest, FolderOrderRequest, FolderRenameRequest, RefusalResponse
from app.services.transcript_storage_service import (
    FolderNameTaken, FolderNotFound, FolderOrderStale, TranscriptStorageService,
)

router = APIRouter(prefix="/folders", tags=["folders"])

_TAKEN = {409: {"model": RefusalResponse}}


def _name_taken(exc: FolderNameTaken) -> Refusal:
    return Refusal("folder_name_taken", str(exc), status_code=409)


@router.get("", response_model=list[Folder])
def list_folders(storage: TranscriptStorageService = Depends(get_storage_service)):
    """Every folder, empty ones too, in the order they were made; the UI sorts
    them by name. Which recordings are in one is folder_id of GET /transcripts."""
    return storage.list_folders()


@router.post("", status_code=201, response_model=Folder, responses=_TAKEN)
def create_folder(body: FolderCreateRequest, storage: TranscriptStorageService = Depends(get_storage_service)):
    """Make a folder and move transcript_ids into it, both or neither. Ids that
    are not there are skipped. A name another folder has, whatever its case, is
    refused with folder_name_taken."""
    try:
        return Folder(id=storage.create_folder(body.name, body.transcript_ids), name=body.name)
    except FolderNameTaken as exc:
        raise _name_taken(exc) from exc


@router.patch("/{folder_id}", response_model=Folder, responses=_TAKEN)
def rename_folder(folder_id: int, body: FolderRenameRequest,
                  storage: TranscriptStorageService = Depends(get_storage_service)):
    """Rename a folder; folder_name_taken as when making one."""
    try:
        storage.rename_folder(folder_id, body.name)
    except FolderNotFound as exc:
        raise HTTPException(status_code=404, detail="Folder not found") from exc
    except FolderNameTaken as exc:
        raise _name_taken(exc) from exc
    return Folder(id=folder_id, name=body.name)


@router.put("/{folder_id}/order", status_code=204, responses={409: {"model": RefusalResponse}})
def set_folder_order(folder_id: int, body: FolderOrderRequest,
                     storage: TranscriptStorageService = Depends(get_storage_service)):
    """The order of the recordings in a folder, top first: every one in it once.
    A list that is not exactly those in it now is refused with folder_order_stale."""
    try:
        storage.set_folder_order(folder_id, body.ids)
    except FolderNotFound as exc:
        raise HTTPException(status_code=404, detail="Folder not found") from exc
    except FolderOrderStale as exc:
        raise Refusal("folder_order_stale", str(exc), status_code=409) from exc


@router.delete("/{folder_id}", status_code=204)
def delete_folder(folder_id: int, storage: TranscriptStorageService = Depends(get_storage_service)):
    """Delete a folder. Its recordings stay, in no folder."""
    try:
        storage.delete_folder(folder_id)
    except FolderNotFound as exc:
        raise HTTPException(status_code=404, detail="Folder not found") from exc

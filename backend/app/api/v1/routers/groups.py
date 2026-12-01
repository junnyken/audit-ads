"""Dashboard-only, no-store local Group API. If-Match always names group version."""

import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Header, Query, Request, Response

from app.api.v1.routers.email_registry import Ctx, PrivateRoute, allowed_query, detail_response, version
from app.schemas import group_registry as s
from app.schemas.common import StrictPayload
from app.services.group_registry import GroupRegistryService

router = APIRouter(prefix="/groups", tags=["groups"], route_class=PrivateRoute)
Match = Annotated[str | None, Header(alias="If-Match")]


@router.post("", status_code=201)
def create(ctx: Ctx, payload: s.Create, response: Response):
    return detail_response(response, GroupRegistryService(ctx).create(payload))


@router.get("")
def listing(
    ctx: Ctx,
    request: Request,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 25,
    archived: Literal["exclude", "only", "all"] = "exclude",
):
    allowed_query(request, {"page", "page_size", "archived"})
    return GroupRegistryService(ctx).listing(page, page_size, archived)


@router.get("/{gid}")
def detail(ctx: Ctx, gid: uuid.UUID, response: Response):
    return detail_response(response, GroupRegistryService(ctx).detail(gid))


@router.patch("/{gid}")
def update(ctx: Ctx, gid: uuid.UUID, payload: s.Patch, response: Response, if_match: Match = None):
    return detail_response(response, GroupRegistryService(ctx).mutate(gid, payload, version(if_match)))


@router.post("/{gid}/archive")
def archive(ctx: Ctx, gid: uuid.UUID, payload: StrictPayload, response: Response, if_match: Match = None):
    return detail_response(response, GroupRegistryService(ctx).mutate(gid, None, version(if_match), True))


@router.get("/{gid}/rules")
def rules(ctx: Ctx, gid: uuid.UUID):
    return GroupRegistryService(ctx).rules(gid)


@router.post("/{gid}/rules", status_code=201)
def new_rules(ctx: Ctx, gid: uuid.UUID, payload: s.Rules, if_match: Match = None):
    return GroupRegistryService(ctx).revision(gid, payload, version(if_match))


@router.patch("/{gid}/rules/{rid}")
def update_rules(ctx: Ctx, gid: uuid.UUID, rid: uuid.UUID, payload: s.Rules, if_match: Match = None):
    return GroupRegistryService(ctx).revision(gid, payload, version(if_match), rid)


@router.post("/{gid}/rules/{rid}/approve")
def approve(ctx: Ctx, gid: uuid.UUID, rid: uuid.UUID, payload: StrictPayload, if_match: Match = None):
    return GroupRegistryService(ctx).revision(gid, None, version(if_match), rid, True)


@router.post("/{gid}/draft-check")
def precheck(ctx: Ctx, gid: uuid.UUID, payload: s.Draft):
    return GroupRegistryService(ctx).precheck(gid, payload.text)

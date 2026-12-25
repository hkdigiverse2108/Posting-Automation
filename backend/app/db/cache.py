import json
from os import getenv
import redis

_client: redis.Redis | None = None


def get_redis() -> redis.Redis | None:
    """Return a Redis client if REDIS_URL is configured and reachable, else None."""
    global _client
    url = getenv("REDIS_URL", "").strip()
    if not url:
        return None
    if _client is None:
        _client = redis.from_url(url, decode_responses=True, socket_connect_timeout=1)
    return _client


def cache_get(key: str):
    r = get_redis()
    if r is None:
        return None
    try:
        raw = r.get(key)
        return json.loads(raw) if raw else None
    except Exception:
        return None


def cache_set(key: str, val, ttl: int = 30):
    r = get_redis()
    if r is None:
        return
    try:
        r.setex(key, ttl, json.dumps(val))
    except Exception:
        pass


def cache_del(*keys: str):
    r = get_redis()
    if r is None or not keys:
        return
    try:
        r.delete(*keys)
    except Exception:
        pass

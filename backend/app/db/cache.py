import json
import time
from os import getenv
import redis

_client: redis.Redis | None = None
_retry_after: float = 0.0


def get_redis() -> redis.Redis | None:
    """Return a Redis client if REDIS_URL is configured and reachable, else None."""
    global _client, _retry_after
    url = getenv("REDIS_URL", "").strip()
    if not url or "your_host" in url:
        return None
    if time.monotonic() < _retry_after:
        return None
    if _client is None:
        _client = redis.from_url(
            url,
            decode_responses=True,
            protocol=2,
            socket_connect_timeout=1,
            socket_timeout=1,
        )
    return _client


def _mark_down():
    global _retry_after
    _retry_after = time.monotonic() + 60.0


def cache_get(key: str):
    r = get_redis()
    if r is None:
        return None
    try:
        raw = r.get(key)
        return json.loads(raw) if raw else None
    except Exception:
        _mark_down()
        return None


def cache_set(key: str, val, ttl: int = 30):
    r = get_redis()
    if r is None:
        return
    try:
        r.setex(key, ttl, json.dumps(val))
    except Exception:
        _mark_down()


def cache_del(*keys: str):
    r = get_redis()
    if r is None or not keys:
        return
    try:
        r.delete(*keys)
    except Exception:
        _mark_down()


def cache_version(key: str) -> str:
    r = get_redis()
    if r is None:
        return "0"
    try:
        val = r.get(key)
        return str(val or "0")
    except Exception:
        _mark_down()
        return "0"


def cache_bump(key: str):
    r = get_redis()
    if r is None:
        return
    try:
        r.incr(key)
    except Exception:
        _mark_down()


def acquire_lock(key: str, ttl: int = 300) -> bool:
    """Acquire a distributed Redis lock. Fails open (True) if Redis is unavailable."""
    r = get_redis()
    if r is None:
        return True
    try:
        return bool(r.set(key, "1", nx=True, ex=ttl))
    except Exception:
        _mark_down()
        return True


def release_lock(key: str):
    cache_del(key)


def rate_limit_allow(key: str, limit: int = 15, window_s: int = 60) -> bool:
    """Fixed-window Redis rate limiter. Fails open (True) if Redis is unavailable."""
    r = get_redis()
    if r is None:
        return True
    try:
        count = r.incr(key)
        if count == 1:
            r.expire(key, window_s)
        return int(count) <= limit
    except Exception:
        _mark_down()
        return True

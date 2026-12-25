from typing import Literal

from pydantic import BaseModel, Field


class Login(BaseModel):
    email: str
    password: str


class SetupOwner(BaseModel):
    name: str = Field(min_length=1, max_length=80, pattern=r"\S")
    email: str = Field(min_length=3, max_length=254, pattern=r"^[^@\s]+@[^@\s]+$")
    password: str = Field(min_length=12, max_length=128)


class Sub(BaseModel):
    role: Literal["sub", "admin"] = "sub"
    name: str = Field(min_length=1, max_length=80, pattern=r"\S")
    email: str = Field(min_length=3, max_length=254, pattern=r"^[^@\s]+@[^@\s]+$")
    title: str = ""
    password: str = Field(min_length=12, max_length=128)
    modules: list[str]


class Mods(BaseModel):
    modules: list[str]


class Task(BaseModel):
    title: str = Field(min_length=1)
    date: str
    time: str = "09:00"
    done: bool = False

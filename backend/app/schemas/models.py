from typing import Literal

from pydantic import BaseModel, Field


class Login(BaseModel):
    email: str
    password: str


class SetupOwner(BaseModel):
    name: str = Field(min_length=1, max_length=80, pattern=r"\S")
    email: str = Field(min_length=3, max_length=254, pattern=r"^[^@\s]+@[^@\s]+$")
    password: str = Field(min_length=1, max_length=128, pattern=r"\S")


class Sub(BaseModel):
    role: Literal["sub", "admin"] = "sub"
    name: str = Field(min_length=1, max_length=80, pattern=r"\S")
    email: str = Field(min_length=3, max_length=254, pattern=r"^[^@\s]+@[^@\s]+$")
    title: str = ""
    password: str = Field(min_length=1, max_length=128, pattern=r"\S")
    modules: list[str]


class SubUpdate(BaseModel):
    role: Literal["sub", "admin"] = "sub"
    name: str = Field(min_length=1, max_length=80, pattern=r"\S")
    email: str = Field(min_length=3, max_length=254, pattern=r"^[^@\s]+@[^@\s]+$")
    title: str = ""
    password: str = ""
    modules: list[str]


class ProfileUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=80, pattern=r"\S")
    title: str = Field(default="", max_length=80)
    avatar: str | None = None


class ChangePassword(BaseModel):
    old_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=1, max_length=128, pattern=r"\S")
    confirm_password: str = Field(min_length=1, max_length=128)


class Mods(BaseModel):
    modules: list[str]


class Task(BaseModel):
    title: str = Field(min_length=1)
    date: str
    time: str = "09:00"
    done: bool = False

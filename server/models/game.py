from datetime import datetime, timezone
from sqlalchemy import Column, DateTime, Integer, String, Text

from db.session import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Player(Base):
    __tablename__ = "players"

    id = Column(String(64), primary_key=True, index=True)
    name = Column(String(64), nullable=False)
    elo = Column(Integer, nullable=False, default=1200)
    wins = Column(Integer, nullable=False, default=0)
    losses = Column(Integer, nullable=False, default=0)
    draws = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)


class GameRecord(Base):
    __tablename__ = "games"

    id = Column(String(16), primary_key=True, index=True)
    white_player_id = Column(String(64), nullable=True, index=True)
    black_player_id = Column(String(64), nullable=True, index=True)
    white_name = Column(String(64), nullable=True)
    black_name = Column(String(64), nullable=True)
    preset = Column(String(32), nullable=False, default="blitz_5_0")
    settings_json = Column(Text, nullable=False, default="{}")
    fen = Column(Text, nullable=False, default="")
    moves_json = Column(Text, nullable=False, default="[]")
    status = Column(String(48), nullable=False, default="waiting")
    winner = Column(String(16), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow)

from sqlalchemy import Column, String
from db.session import base



class Item(base):
    __tablename__ = "players"
    id = Column(String, primary_key=True, index=True)
    name = Column(String, unique=True)
    
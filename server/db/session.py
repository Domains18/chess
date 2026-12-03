import os
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, declarative_base


DATABASE_URL = os.getenv("DATABASE_URL")

if not DATABASE_URL:
    raise ValueError("database url is not set")


engine = create_engine(DATABASE_URL)
sessionLocal = sessionmaker(autocomit=False, autoflush=False, bind=engine)
base = declarative_base()

def get_database():
    database = sessionLocal()
    try:
        yield database
    finally:
        database.close()
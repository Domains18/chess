# Stage 1: Build and test the C++20 chess engine & settings binary
FROM debian:bookworm-slim AS engine-build
RUN apt-get update && apt-get install -y --no-install-recommends g++ make && rm -rf /var/lib/apt/lists/*
WORKDIR /build/engine
COPY engine/ .
RUN make && make test

# Stage 2: FastAPI + WebSocket runtime with compiled C++ binary
FROM python:3.12-slim
WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY server/ .
COPY --from=engine-build /build/engine/build/chess_engine /app/bin/chess_engine

ENV CHESS_ENGINE_PATH=/app/bin/chess_engine
EXPOSE 8080

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8080"]

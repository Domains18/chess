CXX ?= g++
CXXFLAGS ?= -std=c++20 -O2 -Wall -Wextra

BUILD_DIR := build
ENGINE_BIN := $(BUILD_DIR)/chess_engine
TEST_BIN := $(BUILD_DIR)/test_chess

.PHONY: all test clean

all: $(ENGINE_BIN)

$(ENGINE_BIN): src/main.cpp src/chess.cpp src/chess.hpp src/types.hpp src/json.hpp
	@mkdir -p $(BUILD_DIR)
	$(CXX) $(CXXFLAGS) src/main.cpp src/chess.cpp -o $(ENGINE_BIN)

$(TEST_BIN): tests/test_chess.cpp src/chess.cpp src/chess.hpp src/types.hpp src/json.hpp
	@mkdir -p $(BUILD_DIR)
	$(CXX) $(CXXFLAGS) tests/test_chess.cpp src/chess.cpp -o $(TEST_BIN)

test: $(ENGINE_BIN) $(TEST_BIN)
	./$(TEST_BIN)
	./$(ENGINE_BIN) --cmd '{"cmd":"presets"}' > /dev/null

clean:
	rm -rf $(BUILD_DIR)

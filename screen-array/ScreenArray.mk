include Makefile
SCREEN_LIBS ?= $(JSONCPP_LIBS) $(LIBXML2_LIBS)
SCREEN_SOURCES := $(filter-out src/main.cpp src/imgui_main.cpp src/BackendApiClient.cpp src/CloudAuthWorkflow.cpp src/FirebaseAuth.cpp src/FirebaseStorage.cpp src/editor/service/NativeLocalFileDialogService.cpp $(NFD_DIR)/nfd_portal.cpp,$(APP_CPP_SOURCES))
SCREEN_OBJECTS := $(patsubst %.cpp,build/screen/%.o,$(SCREEN_SOURCES))
SCREEN_FLAGS := -std=c++17 -O0 -w -ffunction-sections -fdata-sections $(COMMON_INCLUDE_FLAGS) $(IMGUI_USER_CONFIG_DEFINE) -DGLM_ENABLE_EXPERIMENTAL -DGLFW_INCLUDE_NONE
build/screen/%.o: %.cpp
	@mkdir -p $(dir $@)
	$(CXX) $(SCREEN_FLAGS) $(DEPFLAGS) -c $< -o $@
SCREEN_TOOL_OBJECTS := build/screen/tools/sor_screen.o build/screen/tools/ScreenArrayMultiImage.o
screen-array: $(SCREEN_OBJECTS) $(SCREEN_TOOL_OBJECTS) $(IMGUI_OBJS) $(C_OBJS)
	$(CXX) -Wl,--gc-sections -o $@ $^ $(SCREEN_LIBS) -lm -ldl -lpthread -lcrypto -lcurl
-include $(SCREEN_OBJECTS:.o=.d) $(SCREEN_TOOL_OBJECTS:.o=.d)

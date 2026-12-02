cmake_minimum_required(VERSION 3.22)
project(FitLabScreenArray LANGUAGES C CXX)

get_filename_component(FITLAB_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../../../../.." ABSOLUTE)
get_filename_component(PROGEN3D_SOURCE_DIR "${PROGEN3D_SOURCE_DIR}" ABSOLUTE)
if(NOT EXISTS "${PROGEN3D_SOURCE_DIR}/Makefile")
    message(FATAL_ERROR "Set PROGEN3D_SOURCE_DIR to the compatible ProGen3D checkout.")
endif()

# Keep the grammar runtime source list in sync with the compatible desktop build.
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${PROGEN3D_SOURCE_DIR}/Makefile")
file(READ "${PROGEN3D_SOURCE_DIR}/Makefile" desktop_makefile)
string(FIND "${desktop_makefile}" "APP_CPP_SOURCES =" source_start)
string(FIND "${desktop_makefile}" "IMGUI_CPP_SOURCES =" source_end)
if(source_start LESS 0 OR source_end LESS_EQUAL source_start)
    message(FATAL_ERROR "The ProGen3D checkout has an incompatible source list.")
endif()
math(EXPR source_length "${source_end} - ${source_start}")
string(SUBSTRING "${desktop_makefile}" ${source_start} ${source_length} source_block)
string(REGEX MATCHALL "\\$\\(SRC_DIR\\)/[A-Za-z0-9_./-]+\\.cpp|stbimage/stb_image_impl\\.cpp" desktop_sources "${source_block}")
list(TRANSFORM desktop_sources REPLACE "^\\$\\(SRC_DIR\\)" "src")
list(FILTER desktop_sources EXCLUDE REGEX "^src/(main|imgui_main|BackendApiClient|CloudAuthWorkflow|FirebaseAuth|FirebaseStorage)\\.cpp$|/(GlfwApplicationWindow|NativeLocalFileDialogService|FirebaseAuthenticationService|BackendAiGrammarProposalService|BackendCloudGrammarRepository|BackendTextureLibraryRepository|DocumentPersistenceService)\\.cpp$")
list(TRANSFORM desktop_sources PREPEND "${PROGEN3D_SOURCE_DIR}/")

set(imgui "${PROGEN3D_SOURCE_DIR}/third_party/vendor/imgui-1.90.1")
set(screen_array "${FITLAB_ROOT}/screen-array")
set(libcrypto "${FITLAB_OPENSSL_DIR}/libcrypto.a")
if(NOT EXISTS "${libcrypto}")
    message(FATAL_ERROR "Missing Android libcrypto.a. Run android/tools/build-native-crypto.sh.")
endif()

add_library(fitlab_screen_array SHARED
    NativeScreenArray.cpp
    "${screen_array}/tools/sor_screen.cpp"
    "${screen_array}/tools/ScreenArrayMultiImage.cpp"
    ${desktop_sources}
    "${PROGEN3D_SOURCE_DIR}/third_party/vendor/glad/src/gl.c"
    "${imgui}/imgui.cpp" "${imgui}/imgui_draw.cpp"
    "${imgui}/imgui_tables.cpp" "${imgui}/imgui_widgets.cpp")
# Keep Android's C library headers ahead of any host headers in /usr/include.
set(fitlab_header_root "${FITLAB_NATIVE_HEADERS}")
if(FITLAB_NATIVE_HEADERS STREQUAL "/usr/include")
    set(fitlab_header_root "")
    target_compile_options(fitlab_screen_array PRIVATE -idirafter /usr/include)
endif()
target_include_directories(fitlab_screen_array PRIVATE
    "${screen_array}/include" "${screen_array}/tools"
    "${PROGEN3D_SOURCE_DIR}" "${PROGEN3D_SOURCE_DIR}/include"
    "${PROGEN3D_SOURCE_DIR}/third_party/vendor/glad/include"
    "${PROGEN3D_SOURCE_DIR}/third_party/debs/stb/usr/include/stb"
    "${imgui}" "${imgui}/backends"
    "${fitlab_header_root}" "${FITLAB_NATIVE_HEADERS}/eigen3"
    "${FITLAB_NATIVE_HEADERS}/jsoncpp" "${FITLAB_NATIVE_HEADERS}/libxml2"
    "${FITLAB_OPENSSL_DIR}/include")
target_compile_features(fitlab_screen_array PRIVATE cxx_std_17)
target_compile_definitions(fitlab_screen_array PRIVATE FITLAB_SCREEN_ARRAY_LIBRARY
    IMGUI_USER_CONFIG="imgui_user_config.h" GLFW_INCLUDE_NONE)
target_compile_options(fitlab_screen_array PRIVATE
    -ffunction-sections -fdata-sections -fvisibility=hidden -fvisibility-inlines-hidden)
target_link_options(fitlab_screen_array PRIVATE
    -Wl,--gc-sections -Wl,--exclude-libs,ALL
    "-Wl,--version-script=${CMAKE_CURRENT_SOURCE_DIR}/exports.map")
set_property(TARGET fitlab_screen_array APPEND PROPERTY LINK_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/exports.map")
target_link_libraries(fitlab_screen_array PRIVATE "${libcrypto}")

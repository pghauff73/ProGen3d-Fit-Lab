#include "ScreenArrayBatch.h"

#include <jni.h>
#include <mutex>
#include <sstream>
#include <stdexcept>

extern "C" JNIEXPORT jbyteArray JNICALL
Java_au_com_progen3d_fitlab_NativeScreenArray_fit(JNIEnv* env, jclass, jstring manifest)
{
    const char* path = env->GetStringUTFChars(manifest, nullptr);
    if (!path) return nullptr;
    try {
        // The desktop engine shares a grammar RNG and decoded-image cache.
        static std::mutex engineMutex;
        std::lock_guard<std::mutex> lock(engineMutex);
        std::ostringstream summary;
        if (runScreenArrayMultiImage(path, summary) != 0)
            throw std::runtime_error("Native screen-array fit failed");
        const auto bytes = summary.str();
        env->ReleaseStringUTFChars(manifest, path);
        path = nullptr;
        auto result = env->NewByteArray(static_cast<jsize>(bytes.size()));
        if (result) env->SetByteArrayRegion(result, 0, static_cast<jsize>(bytes.size()),
                                           reinterpret_cast<const jbyte*>(bytes.data()));
        return result;
    } catch (const std::exception&) {
        if (path) env->ReleaseStringUTFChars(manifest, path);
        auto failure = env->FindClass("java/io/IOException");
        if (failure) env->ThrowNew(failure, "The native multi-image fit failed.");
        return nullptr;
    }
}

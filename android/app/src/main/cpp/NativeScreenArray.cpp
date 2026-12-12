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

extern "C" JNIEXPORT jdoubleArray JNICALL
Java_au_com_progen3d_fitlab_NativeScreenArray_curveOwners(
        JNIEnv* env, jclass, jdoubleArray triangles, jdoubleArray probes)
{
    if (!triangles || !probes) return nullptr;
    auto a=env->GetArrayLength(triangles), b=env->GetArrayLength(probes);
    if (a>8192 || b>4096) return nullptr;
    try {
        std::vector<double> t(a), p(b);
        env->GetDoubleArrayRegion(triangles,0,a,t.data());
        if (env->ExceptionCheck()) return nullptr;
        env->GetDoubleArrayRegion(probes,0,b,p.data());
        if (env->ExceptionCheck()) return nullptr;
        const auto owners=screenArrayCurveOwners(t,p);
        jdoubleArray out=env->NewDoubleArray(b);
        if (out) env->SetDoubleArrayRegion(out,0,b,owners.data());
        return out;
    } catch (const std::exception&) {
        return nullptr;
    }
}

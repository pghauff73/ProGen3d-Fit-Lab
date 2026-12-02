#pragma once
// SOR M2.1B: immutable process-local material configuration. C++17.
#include <cmath>
#include <cstdlib>
#include <fstream>
#include <iostream>
#include <locale>
#include <map>
#include <mutex>
#include <set>
#include <sstream>
#include <stdexcept>
#include <string>
namespace sor_matte {
struct Material {
    std::string alias, slot;
    float sigma, roughness, specular, sheen, period, ambient;
};
inline bool is_alias(const std::string& name) { return name.rfind("SOR_", 0) == 0; }
inline bool valid_alias(const std::string& name) {
    return is_alias(name) && name.size()>4 && name.size()<=80 && name.find_first_not_of("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_")==std::string::npos;
}
inline bool valid_slot(const std::string& name) {
    for(int i=1;i<=20;++i) if(name=="usertexture"+std::to_string(i)) return true;
    return false;
}
inline bool bounded(float x,float lo,float hi) {return std::isfinite(x)&&x>=lo&&x<=hi;}
struct Registry {
    std::map<std::string, Material> slots;
    std::map<std::string, std::string> aliases;
    static Registry read(std::istream& in) {
        Registry r; std::string line;
        if(!std::getline(in,line) || line!="SOR_MATTE_V1") throw std::runtime_error("Invalid SOR matte registry header");
        while(std::getline(in,line)) {
            if(line.empty()) continue;
            Material m{}; std::istringstream s(line); s.imbue(std::locale::classic()); std::string extra;
            if(!(s>>m.alias>>m.slot>>m.sigma>>m.roughness>>m.specular>>m.sheen>>m.period>>m.ambient) || (s>>extra) ||
               !valid_alias(m.alias)||!valid_slot(m.slot)||!bounded(m.sigma,0,90)||!bounded(m.roughness,.045f,1)||
               !bounded(m.specular,0,1)||!bounded(m.sheen,0,1)||!bounded(m.period,1e-5f,1e4f)||!bounded(m.ambient,0,10))
                throw std::runtime_error("Invalid SOR matte record: "+line);
            if(r.slots.count(m.slot)||r.aliases.count(m.alias)) throw std::runtime_error("Duplicate SOR matte slot or alias");
            r.aliases.emplace(m.alias,m.slot); r.slots.emplace(m.slot,m);
        }
        if(in.bad()||r.slots.empty()) throw std::runtime_error("Unreadable or empty SOR matte registry");
        return r;
    }
    const Material* find(const std::string& name) const {
        auto it=slots.find(name); return it==slots.end()?nullptr:&it->second;
    }
    std::string resolve(const std::string& name) const {
        if(!is_alias(name)) return name;
        auto it=aliases.find(name); return it==aliases.end()?std::string{}:it->second;
    }
};
inline thread_local const Registry* activeRegistry = nullptr;

class ScopedRegistry {
public:
    explicit ScopedRegistry(const Registry* selected) : previous(activeRegistry) {
        if (selected) activeRegistry = selected;
    }

    ~ScopedRegistry() { activeRegistry = previous; }

    ScopedRegistry(const ScopedRegistry&) = delete;
    ScopedRegistry& operator=(const ScopedRegistry&) = delete;

private:
    const Registry* previous;
};

inline const Registry& registry() {
    if (activeRegistry) return *activeRegistry;
    static const Registry r=[] {
        const char* path=std::getenv("PROGEN3D_SOR_MATTE_REGISTRY");
        if(!path||!*path) return Registry{};
        std::ifstream in(path);
        if(!in) throw std::runtime_error("Cannot open SOR matte registry");
        return Registry::read(in);
    }();
    return r;
}
inline std::string resolve(const std::string& name) {
    // Ordinary grammars do not need to read the optional registry during parsing.
    return is_alias(name)?registry().resolve(name):name;
}
inline const Material* lookup(const std::string& name) {return registry().find(name);}
inline void record_binding(const Material& m) {
    static std::mutex mutex; static std::set<std::string> seen;
    std::lock_guard<std::mutex> lock(mutex);
    if(seen.insert(m.slot).second) std::cerr<<"SOR_MATTE_BOUND "<<m.alias<<' '<<m.slot<<'\n';
}
}

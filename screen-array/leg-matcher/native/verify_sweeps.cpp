// Exercise the actual ProGen3D descriptor parser, specification validator and mesher.
#include "grammar/service/ShapeSpecificationParser.h"
#include "geometry/service/TaperedSweepMeshGenerator.h"
#include "geometry/service/TaperedSweepSpecificationValidator.h"

#include <fstream>
#include <iostream>
#include <regex>
#include <stdexcept>
#include <string>
#include <vector>

int main(int argc, char **argv)
{
    if (argc != 2) return 2;
    std::ifstream file(argv[1]);
    if (!file) return 2;
    const std::regex token(R"([()]|[^()\s]+)");
    unsigned count = 0;
    for (std::string line; std::getline(file, line);) {
        const auto start = line.find("TaperedSweep(");
        if (start == std::string::npos) continue;
        const auto text = line.substr(start);
        std::vector<std::string> tokens;
        for (auto it = std::sregex_iterator(text.begin(), text.end(), token);
             it != std::sregex_iterator(); ++it) tokens.push_back(it->str());
        std::size_t pos = 1;
        auto atom = [](const std::vector<std::string>& t, std::size_t* n, const std::string&) {
            return t.at((*n)++);
        };
        std::string error;
        auto literal = ShapeSpecificationParser().parseNestedDescriptor(
            "TaperedSweep", tokens, &pos, atom, &error);
        if (!literal) throw std::runtime_error(error);
        TaperedSweepShapeSpecificationCandidate spec;
        bool caps = false;
        for (const auto& option : literal->options()) {
            const auto& args = option.arguments();
            auto number = [&](unsigned i){ return std::stof(args.at(i).sourceText()); };
            if (option.optionName() == "samples") {
                for (unsigned i=0; i < args.size(); i+=4) {
                    spec.path_points.emplace_back(number(i),number(i+1),number(i+2));
                    spec.radii.push_back(number(i+3));
                }
            } else if (option.optionName() == "up") spec.up_hint = {number(0),number(1),number(2)};
            else if (option.optionName() == "segments") spec.circumferential_segments = int(number(0));
            else if (option.optionName() == "cap") caps = args.at(0).sourceText() == "all";
        }
        if (!caps || spec.path_points.size() != 2) throw std::runtime_error("Expected a capped two-station leg");
        auto checked = TaperedSweepSpecificationValidator().validate(spec, &error);
        if (!checked) throw std::runtime_error(error);
        auto built = TaperedSweepMeshGenerator().build(*checked);
        if (!built.succeeded()) throw std::runtime_error(built.firstDiagnostic());
        const auto& mesh = *built.generatedMesh().mesh();
        std::cout << "Leg " << ++count << ": " << mesh.vertices.size() << " vertices, "
                  << mesh.faces.size() << " triangles\n";
        if (mesh.faces.empty()) return 1;
    }
    return count == 4 ? 0 : 1;
}

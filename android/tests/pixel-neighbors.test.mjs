import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {fileURLToPath} from 'node:url';

const source=fileURLToPath(new URL('../workspace/pixel-neighbors.js',import.meta.url));
const context={};
runInNewContext(readFileSync(source,'utf8'),context,{filename:source});
const {map,neighbors}=context.FitLabPixelNeighbors;
const rgb=values=>Float32Array.from(values.flatMap(value=>[value,value,value]));

// Diagonal connectivity works even when both orthogonal bridging cells are excluded.
let graph=map(rgb([.2,0,0,.2]),Uint8Array.from([1,2,2,1]),2,2,.01);
assert.equal(graph.validPixels,2);
assert.equal(graph.edges,1);
assert.equal(graph.components.length,1);
assert.deepEqual(Array.from(neighbors(graph,0,0)),['SE']);
assert.deepEqual(Array.from(neighbors(graph,1,1)),['NW']);

// Connectivity is transitive, but only directly adjacent pairs are compared.
graph=map(rgb([0,.03,.06]),Uint8Array.from([1,1,1]),3,1,.06);
assert.equal(graph.edges,2);
assert.equal(graph.components.length,1);
assert.equal(graph.components[0].size,3);
assert.deepEqual(Array.from(neighbors(graph,1,0)),['E','W']);

// Below means strictly less: a zero threshold forms no links.
graph=map(rgb([0,0]),Uint8Array.from([1,1]),2,1,0);
assert.equal(graph.edges,0);
assert.equal(graph.components.length,2);

// Never wrap from one row end to the start of the next.
graph=map(rgb([0,0,0,0,0,0]),Uint8Array.from([0,0,1,1,0,0]),3,2,.1);
assert.equal(graph.edges,0);
assert.equal(graph.components.length,2);

// Distance uses all three linear RGB channels, not the largest single channel.
graph=map(Float32Array.from([0,0,0,.04,.04,0]),Uint8Array.from([1,1]),2,1,.05);
assert.equal(graph.edges,0);
graph=map(Float32Array.from([0,0,0,.04,.04,0]),Uint8Array.from([1,1]),2,1,.06);
assert.equal(graph.edges,1);

assert.throws(()=>map(new Float32Array(3),new Uint8Array(2),2,1,.1),/Invalid/);
console.log('Eight-neighbor RGB graph, exclusion, threshold, transitivity and row boundaries passed.');

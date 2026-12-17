/**
 * Tests for OWL 2 RL datatype rules (dt-*).
 */
import { describe, it, expect } from 'vitest';
import DataFactory from '@rdfjs/data-model';
import type * as rdfjs from '@rdfjs/types';
import { QuadIndex } from '../../quad-index.js';
import type { InferenceResult } from '../../inference-result.js';
import { datatypesJoin, datatypesSingleQuad } from './datatypes.js';

const { namedNode, literal, blankNode } = DataFactory;
const quad = DataFactory.quad.bind(DataFactory);

const XSD = 'http://www.w3.org/2001/XMLSchema#';
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const OWL_THING = 'http://www.w3.org/2002/07/owl#Thing';
const OWL_NOTHING = 'http://www.w3.org/2002/07/owl#Nothing';
const OWL_SAME_AS = 'http://www.w3.org/2002/07/owl#sameAs';
const OWL_DIFFERENT_FROM = 'http://www.w3.org/2002/07/owl#differentFrom';

const subject = namedNode('urn:s');
const predicate = namedNode('urn:p');
const rdfType = namedNode(RDF_TYPE);

/**
 * Creates a literal with the given lexical form and an XSD datatype.
 *
 * @param value The lexical form.
 * @param localName The local name of the XSD datatype, e.g. `integer`.
 * @returns The typed literal.
 */
function xsd(value: string, localName: string): rdfjs.Literal {
    return literal(value, namedNode(XSD + localName));
}

/**
 * Creates a quad stating that a literal has the given type.
 *
 * @param typedLiteral The literal used as the subject.
 * @param type The type of the literal.
 * @returns The `rdf:type` quad.
 */
function literalType(typedLiteral: rdfjs.Literal, type: rdfjs.Quad_Object): rdfjs.Quad {
    return quad(typedLiteral as unknown as rdfjs.Quad_Subject, rdfType, type);
}

/**
 * Creates an index holding the given quads.
 *
 * @param quads The quads to index.
 * @returns The populated index.
 */
function makeIndex(...quads: rdfjs.Quad[]): QuadIndex {
    const index = new QuadIndex();

    for (const indexedQuad of quads) {
        index.add(indexedQuad);
    }

    return index;
}

/**
 * Returns the rule names of the given inference results.
 *
 * @param results The inference results.
 * @returns The rule name of each result, in order.
 */
function rulesOf(results: Iterable<InferenceResult>): string[] {
    return [...results].map(result => result.rule);
}

describe('datatypesSingleQuad', () => {
    it('ignores quads whose object is not a literal', () => {
        expect(rulesOf(datatypesSingleQuad(quad(subject, predicate, namedNode('urn:o')), makeIndex()))).toEqual([]);
    });

    it('ignores literals without a datatype', () => {
        const untyped = { termType: 'Literal', value: 'x', language: '', datatype: undefined } as unknown as rdfjs.Literal;

        expect(rulesOf(datatypesSingleQuad(quad(subject, predicate, untyped), makeIndex()))).toEqual([]);
    });

    it('ignores literals that are not well-typed', () => {
        expect(rulesOf(datatypesSingleQuad(quad(subject, predicate, xsd('abc', 'integer')), makeIndex()))).toEqual([]);
    });

    it('dt-type2: types a well-typed literal with its datatype', () => {
        const value = xsd('1', 'integer');
        const results = [...datatypesSingleQuad(quad(subject, predicate, value), makeIndex())];

        expect(results).toHaveLength(1);
        expect(results[0].rule).toBe('dt-type2');
        expect(results[0].quad.subject.value).toBe('1');
        expect(results[0].quad.object.value).toBe(XSD + 'integer');
    });

    it('dt-not-type: detects a literal typed with a disjoint datatype', () => {
        const value = xsd('1', 'integer');
        const index = makeIndex(literalType(value, namedNode(XSD + 'string')));
        const results = [...datatypesSingleQuad(quad(subject, predicate, value), index)];
        const inconsistency = results.find(result => result.rule === 'dt-not-type');

        expect(inconsistency?.quad.subject.value).toBe(OWL_THING);
        expect(inconsistency?.quad.object.value).toBe(OWL_NOTHING);
        expect(inconsistency?.antecedents).toHaveLength(3);
        expect(inconsistency?.antecedents[2].object.value).toBe(XSD + 'string');
    });

    it('ignores existing types that are the same, compatible or not named', () => {
        const value = xsd('1', 'integer');
        const index = makeIndex(
            literalType(value, namedNode(XSD + 'integer')),
            literalType(value, namedNode(XSD + 'decimal')),
            literalType(value, blankNode('restriction')),
        );

        expect(rulesOf(datatypesSingleQuad(quad(subject, predicate, value), index))).toEqual(['dt-type2']);
    });
});

describe('datatypesJoin', () => {
    it('dt-eq: relates literals with the same value', () => {
        const index = makeIndex(
            literalType(xsd('1', 'integer'), namedNode(XSD + 'integer')),
            literalType(xsd('01', 'integer'), namedNode(XSD + 'integer')),
        );
        const results = [...datatypesJoin(index)];

        expect(rulesOf(results)).toEqual(['dt-eq']);
        expect(results[0].quad.predicate.value).toBe(OWL_SAME_AS);
        expect(results[0].antecedents).toHaveLength(2);
    });

    it('dt-eq: relates literals with the same lexical form and value but different datatypes', () => {
        const index = makeIndex(
            literalType(xsd('1', 'integer'), namedNode(XSD + 'integer')),
            literalType(xsd('1', 'short'), namedNode(XSD + 'short')),
        );
        const results = [...datatypesJoin(index)];

        expect(rulesOf(results)).toEqual(['dt-eq']);
        expect((results[0].quad.subject as rdfjs.Literal).datatype.value).toBe(XSD + 'integer');
        expect((results[0].quad.object as rdfjs.Literal).datatype.value).toBe(XSD + 'short');
    });

    it('dt-diff: relates literals of the same kind with different values', () => {
        const index = makeIndex(
            literalType(xsd('1', 'integer'), namedNode(XSD + 'integer')),
            literalType(xsd('2', 'integer'), namedNode(XSD + 'integer')),
        );
        const results = [...datatypesJoin(index)];

        expect(rulesOf(results)).toEqual(['dt-diff']);
        expect(results[0].quad.predicate.value).toBe(OWL_DIFFERENT_FROM);
    });

    it('does not compare literals of different kinds or a literal with itself', () => {
        const value = xsd('1', 'integer');
        const index = makeIndex(
            literalType(value, namedNode(XSD + 'integer')),
            literalType(value, namedNode(XSD + 'decimal')),
            literalType(xsd('a', 'string'), namedNode(XSD + 'string')),
        );

        expect(rulesOf(datatypesJoin(index))).toEqual([]);
    });

    it('skips non-literal subjects, unnamed types and literals that are not well-typed', () => {
        const index = makeIndex(
            quad(subject, rdfType, namedNode('urn:Class')),
            literalType(xsd('1', 'integer'), blankNode('restriction')),
            literalType(xsd('abc', 'integer'), namedNode(XSD + 'integer')),
        );

        expect(rulesOf(datatypesJoin(index))).toEqual([]);
    });
});

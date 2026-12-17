import { describe, it, expect } from 'vitest';
import { RdfStore } from 'rdf-stores';
import DataFactory from '@rdfjs/data-model';
import * as rdfjs from '@rdfjs/types';
const { namedNode, quad, literal, blankNode } = DataFactory;
import { OwlRlReasoner } from '../index.js';
import { ReasonerBase } from '../reasoner-base.js';
import { QuadIndex } from '../quad-index.js';

const sourceGraph = namedNode('https://example.org/ontology');

function makeStore(...quads: rdfjs.Quad[]) {
    const store = RdfStore.createDefault().asDataset();

    for (const q of quads) {
        store.add(q);
    }

    return store;
}

describe('OwlRlReasoner', () => {
    it('should create a reasoner instance without arguments', () => {
        const reasoner = new OwlRlReasoner();
        expect(reasoner).toBeDefined();
    });

    it('expand() should return an iterable', () => {
        const store = makeStore();
        const reasoner = new OwlRlReasoner();
        const result = reasoner.infer(store, [sourceGraph]);
        expect(typeof result[Symbol.iterator]).toBe('function');
    });

    it('expand() should yield axiomatic triples for an empty graph', () => {
        const store = makeStore();
        const reasoner = new OwlRlReasoner();
        const inferred = [...reasoner.infer(store, [sourceGraph])];
        // Axioms (prp-ap annotation properties, cls-thing/nothing, dt-type1 datatypes) are always yielded.
        expect(inferred.length).toBeGreaterThan(0);
    });

    it('expand() should not yield source triples', () => {
        const a = namedNode('https://example.org/A');
        const b = namedNode('https://example.org/B');
        const p = namedNode('https://example.org/prop');
        const store = makeStore(quad(a, p, b, sourceGraph));
        const reasoner = new OwlRlReasoner();
        const inferred = [...reasoner.infer(store, [sourceGraph])];
        // Source triple (a p b) must not appear in the inferred set.
        const sourceInInferred = inferred.some(q =>
            q.subject.value === a.value &&
            q.predicate.value === p.value &&
            q.object.value === b.value
        );
        expect(sourceInInferred).toBe(false);
    });

    it('materializes eq-ref by default', () => {
        const a = namedNode('https://example.org/A');
        const b = namedNode('https://example.org/B');
        const p = namedNode('https://example.org/prop');
        const store = makeStore(quad(a, p, b, sourceGraph));
        const reasoner = new OwlRlReasoner();
        const inferred = [...reasoner.infer(store, [sourceGraph])];

        const hasEqRef = inferred.some(q =>
            q.subject.value === a.value &&
            q.predicate.value === 'http://www.w3.org/2002/07/owl#sameAs' &&
            q.object.value === a.value,
        );

        expect(hasEqRef).toBe(true);
    });

    it('can disable eq-ref with equalityRef: false', () => {
        const a = namedNode('https://example.org/A');
        const b = namedNode('https://example.org/B');
        const p = namedNode('https://example.org/prop');
        const store = makeStore(quad(a, p, b, sourceGraph));
        const reasoner = new OwlRlReasoner({ equalityRef: false });
        const inferred = [...reasoner.infer(store, [sourceGraph])];

        const hasSubjectEqRef = inferred.some(q =>
            q.subject.value === a.value &&
            q.predicate.value === 'http://www.w3.org/2002/07/owl#sameAs' &&
            q.object.value === a.value,
        );

        const hasObjectEqRef = inferred.some(q =>
            q.subject.value === b.value &&
            q.predicate.value === 'http://www.w3.org/2002/07/owl#sameAs' &&
            q.object.value === b.value,
        );

        expect(hasSubjectEqRef).toBe(false);
        expect(hasObjectEqRef).toBe(false);
    });

    describe('datatype options', () => {
        const integerType = 'http://www.w3.org/2001/XMLSchema#integer';
        const differentFrom = 'http://www.w3.org/2002/07/owl#differentFrom';
        const rdfType = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';

        /**
         * Infers from two integer-valued statements with the given options.
         *
         * @param options The reasoner options.
         * @returns The inferred quads.
         */
        function inferFromIntegers(options: ConstructorParameters<typeof OwlRlReasoner>[0]): rdfjs.Quad[] {
            const a = namedNode('https://example.org/A');
            const p = namedNode('https://example.org/prop');
            const store = makeStore(
                quad(a, p, literal('1', namedNode(integerType)), sourceGraph),
                quad(a, p, literal('2', namedNode(integerType)), sourceGraph),
            );

            return [...new OwlRlReasoner(options).infer(store, [sourceGraph])];
        }

        /**
         * Returns whether any of the quads has the given predicate and a literal subject.
         *
         * @param inferred The quads to search.
         * @param predicate The predicate IRI.
         * @returns `true` if such a quad exists.
         */
        function hasLiteralStatement(inferred: rdfjs.Quad[], predicate: string): boolean {
            return inferred.some(q => q.subject.termType === 'Literal' && q.predicate.value === predicate);
        }

        it('applies the datatype rules by default', () => {
            const inferred = inferFromIntegers({});

            expect(hasLiteralStatement(inferred, rdfType)).toBe(true);
            expect(hasLiteralStatement(inferred, differentFrom)).toBe(true);
        });

        it('can disable the datatype joins with datatypeJoins: false', () => {
            const inferred = inferFromIntegers({ datatypeJoins: false });

            expect(hasLiteralStatement(inferred, rdfType)).toBe(true);
            expect(hasLiteralStatement(inferred, differentFrom)).toBe(false);
        });

        it('can disable all datatype rules with datatypeValueSpace: false', () => {
            const inferred = inferFromIntegers({ datatypeValueSpace: false });

            expect(hasLiteralStatement(inferred, rdfType)).toBe(false);
            expect(hasLiteralStatement(inferred, differentFrom)).toBe(false);
        });
    });
});

describe('OwlRlReasoner with distinct terms of the same value', () => {
    const owlSameAs = 'http://www.w3.org/2002/07/owl#sameAs';

    it('does not report a literal as inconsistent because another literal has the same lexical form', () => {
        const store = makeStore(
            quad(namedNode('urn:a'), namedNode('urn:p'), literal('1', namedNode('http://www.w3.org/2001/XMLSchema#integer')), sourceGraph),
            quad(namedNode('urn:b'), namedNode('urn:q'), literal('1'), sourceGraph),
        );

        expect(new OwlRlReasoner().getReportForAllQuads(store, [sourceGraph]).consistent).toBe(true);
    });

    it('does not relate a literal to the resource whose IRI is its lexical form', () => {
        const store = makeStore(
            quad(namedNode('urn:a'), namedNode('urn:p'), literal('urn:C'), sourceGraph),
            quad(namedNode('urn:C'), namedNode(owlSameAs), namedNode('urn:D'), sourceGraph),
        );
        const inferred = [...new OwlRlReasoner().infer(store, [sourceGraph])];

        const relatesLiteral = inferred.some(q =>
            q.predicate.value === owlSameAs &&
            (q.subject.termType === 'Literal') !== (q.object.termType === 'Literal'),
        );

        expect(relatesLiteral).toBe(false);
    });

    it('keeps blank nodes as blank nodes in inferred statements', () => {
        const store = makeStore(
            quad(blankNode('x'), namedNode(owlSameAs), namedNode('urn:a'), sourceGraph),
            quad(namedNode('urn:a'), namedNode(owlSameAs), namedNode('urn:b'), sourceGraph),
        );
        const inferred = [...new OwlRlReasoner().infer(store, [sourceGraph])];

        const terms = inferred.flatMap(q => [q.subject, q.object]).filter(term => term.value === 'x');

        expect(terms.length).toBeGreaterThan(0);
        expect(terms.every(term => term.termType === 'BlankNode')).toBe(true);
    });
});

describe('ReasonerBase default axioms', () => {
    it('base axioms() yields nothing when not overridden', () => {
        class MinimalReasoner extends ReasonerBase {
            protected *inferFromQuad(_quad: ReturnType<typeof quad>, _index: QuadIndex) {}
            protected *inferFromIndex(_index: QuadIndex) {}
        }
        const reasoner = new MinimalReasoner();
        const store = RdfStore.createDefault().asDataset();
        const g = namedNode('urn:g');
        const result = [...reasoner.infer(store, [g])];
        expect(result.length).toBe(0);
    });
});


/**
 * OWL 2 RL — Table 5: Property semantics rules (prp-*)
 *
 * @see https://www.w3.org/TR/owl2-profiles/#Reasoning_in_OWL_2_RL_and_RDF_Graphs_using_Rules
 * @see Table 5 — https://www.w3.org/TR/owl2-profiles/#tab-rules-properties
 */
import * as rdfjs from '@rdfjs/types';
import DataFactory from '@rdfjs/data-model';
import { QuadIndex } from '../../quad-index.js';
import { infer, type InferenceResult } from '../../inference-result.js';
import { RDF, RDFS, OWL, rdf, rdfs, owl } from '../vocabulary.js';

const { namedNode } = DataFactory;

// Built-in annotation properties (prp-ap)
// @see https://www.w3.org/TR/owl2-profiles/#tab-rules-properties
const BUILTIN_ANNOTATION_PROPERTIES = [
    RDFS.label, RDFS.comment, RDFS.seeAlso, RDFS.isDefinedBy,
    OWL.deprecated, OWL.versionInfo, OWL.priorVersion,
    OWL.backwardCompatibleWith, OWL.incompatibleWith,
];

function makeTriple(subject: rdfjs.Quad_Subject, predicate: rdfjs.Quad_Predicate, object: rdfjs.Quad_Object): rdfjs.Quad {
    return DataFactory.quad(subject, predicate, object);
}

/**
 * Single-quad property rules that fire once per incoming quad.
 *
 * Rules applied:
 * - prp-dom:  p domain c, x p y  →  x type c
 * - prp-rng:  p range c, x p y  →  y type c
 * - prp-symp: p type SymmetricProperty, x p y  →  y p x
 * - prp-spo1: p1 subPropertyOf p2, x p1 y  →  x p2 y
 * - prp-eqp1: p1 equivalentProperty p2, x p1 y  →  x p2 y
 * - prp-eqp2: p1 equivalentProperty p2, x p2 y  →  x p1 y
 * - prp-inv1: p1 inverseOf p2, x p1 y  →  y p2 x
 * - prp-inv2: p1 inverseOf p2, x p2 y  →  y p1 x
 * - prp-irp:  p type IrreflexiveProperty, x p x  →  inconsistency
 *
 * Rules prp-npa1 and prp-npa2 are handled as join rules in {@link propertyJoin}.
 *
 * @see https://www.w3.org/TR/owl2-profiles/#tab-rules-properties
 */
export function* propertySingleQuad(quad: rdfjs.Quad, index: QuadIndex): Iterable<InferenceResult> {
    const { subject, predicate, object } = quad;
    const predicateIri = predicate.value;
    const subjectKey   = QuadIndex.getTermKey(subject);
    const objectKey    = QuadIndex.getTermKey(object);

    // prp-dom: p domain c, x p y → x type c
    for (const domainClass of index.getObjects(RDFS.domain, predicateIri)) {
        yield infer(
            makeTriple(subject, rdf.type, domainClass),
            'prp-dom',
            quad,
            makeTriple(predicate, namedNode(RDFS.domain), domainClass),
        );
    }

    // prp-rng: p range c, x p y → y type c
    for (const rangeClass of index.getObjects(RDFS.range, predicateIri)) {
        if (object.termType === 'NamedNode' || object.termType === 'BlankNode') {
            yield infer(
                makeTriple(object as rdfjs.Quad_Subject, rdf.type, rangeClass),
                'prp-rng',
                quad,
                makeTriple(predicate, namedNode(RDFS.range), rangeClass),
            );
        }
    }

    // prp-symp: p type SymmetricProperty, x p y → y p x
    if (index.has(RDF.type, predicateIri, OWL.SymmetricProperty)) {
        if (object.termType === 'NamedNode' || object.termType === 'BlankNode') {
            yield infer(
                makeTriple(object as rdfjs.Quad_Subject, predicate, subject as rdfjs.Quad_Object),
                'prp-symp',
                quad,
                makeTriple(predicate, rdf.type, namedNode(OWL.SymmetricProperty)),
            );
        }
    }

    // prp-spo1: p1 subPropertyOf p2, x p1 y → x p2 y
    for (const superProperty of index.getObjects(RDFS.subPropertyOf, predicateIri)) {
        yield infer(
            makeTriple(subject, namedNode(superProperty.value), object),
            'prp-spo1',
            quad,
            makeTriple(predicate, namedNode(RDFS.subPropertyOf), superProperty),
        );
    }

    // prp-eqp1/2: p1 equivalentProperty p2, x p1 y → x p2 y (and vice versa)
    for (const equivalentProperty of index.getObjects(OWL.equivalentProperty, predicateIri)) {
        yield infer(
            makeTriple(subject, namedNode(equivalentProperty.value), object),
            'prp-eqp1',
            quad,
            makeTriple(predicate, namedNode(OWL.equivalentProperty), equivalentProperty),
        );
    }

    for (const equivalentProperty of index.getSubjects(OWL.equivalentProperty, predicateIri)) {
        yield infer(
            makeTriple(subject, equivalentProperty as rdfjs.Quad_Predicate, object),
            'prp-eqp2',
            quad,
            makeTriple(equivalentProperty as rdfjs.Quad_Subject, namedNode(OWL.equivalentProperty), predicate),
        );
    }

    // prp-inv1: p1 inverseOf p2, x p1 y → y p2 x
    for (const inverseProperty of index.getObjects(OWL.inverseOf, predicateIri)) {
        if (object.termType === 'NamedNode' || object.termType === 'BlankNode') {
            yield infer(
                makeTriple(object as rdfjs.Quad_Subject, namedNode(inverseProperty.value), subject as rdfjs.Quad_Object),
                'prp-inv1',
                quad,
                makeTriple(predicate, namedNode(OWL.inverseOf), inverseProperty),
            );
        }
    }

    // prp-inv2: p1 inverseOf p2, x p2 y → y p1 x
    for (const inverseProperty of index.getSubjects(OWL.inverseOf, predicateIri)) {
        if (object.termType === 'NamedNode' || object.termType === 'BlankNode') {
            yield infer(
                makeTriple(object as rdfjs.Quad_Subject, inverseProperty as rdfjs.Quad_Predicate, subject as rdfjs.Quad_Object),
                'prp-inv2',
                quad,
                makeTriple(inverseProperty as rdfjs.Quad_Subject, namedNode(OWL.inverseOf), predicate),
            );
        }
    }

    // prp-irp: p type IrreflexiveProperty, x p x → inconsistency
    if (subjectKey === objectKey && index.has(RDF.type, predicateIri, OWL.IrreflexiveProperty)) {
        yield infer(
            makeTriple(owl.Thing, rdfs.subClassOf, owl.Nothing),
            'prp-irp',
            quad,
            makeTriple(predicate, rdf.type, namedNode(OWL.IrreflexiveProperty)),
        );
    }

    // prp-rflx: p type ReflexiveProperty, x type owl:Thing → x p x
    if (predicateIri === RDF.type) {
        if (objectKey === OWL.Thing) {
            for (const reflexiveProp of index.getSubjects(RDF.type, OWL.ReflexiveProperty)) {
                if (subject.termType === 'NamedNode' || subject.termType === 'BlankNode') {
                    yield infer(
                        makeTriple(subject, reflexiveProp as rdfjs.Quad_Predicate, subject as rdfjs.Quad_Object),
                        'prp-rflx',
                        quad,
                        makeTriple(reflexiveProp as rdfjs.Quad_Subject, rdf.type, namedNode(OWL.ReflexiveProperty)),
                    );
                }
            }
        }

        if (objectKey === OWL.ReflexiveProperty) {
            for (const thing of index.getSubjects(RDF.type, OWL.Thing)) {
                yield infer(
                    makeTriple(thing as rdfjs.Quad_Subject, subject as rdfjs.Quad_Predicate, thing as rdfjs.Quad_Object),
                    'prp-rflx',
                    quad,
                    makeTriple(thing as rdfjs.Quad_Subject, rdf.type, namedNode(OWL.Thing)),
                );
            }
        }
    }

    // prp-npa1: _x assertionProperty p, _x sourceIndividual s, _x targetIndividual o, s p o → inconsistency
    // prp-npa2: _x assertionProperty p, _x sourceIndividual s, _x targetValue v, s p v → inconsistency
    // These are handled more efficiently as join rules.
}

/**
 * Join-based property rules that require scanning the full index.
 *
 * Rules applied:
 * - prp-fp:    p FunctionalProperty, x p y1, x p y2  →  y1 sameAs y2
 * - prp-fp-dif: p FunctionalProperty, Y1 p X1, Y2 p X2, X1 differentFrom X2  →  Y1 differentFrom Y2
 * - prp-ifp:   p InverseFunctionalProperty, y1 p x, y2 p x  →  y1 sameAs y2
 * - prp-ifp-dif: p InverseFunctionalProperty, Y1 p X1, Y2 p X2, Y1 differentFrom Y2  →  X1 differentFrom X2
 * - prp-trp:   p TransitiveProperty, x p y, y p z  →  x p z
 * - prp-asyp:  p AsymmetricProperty, x p y, y p x  →  inconsistency
 * - prp-pdw:   p1 propertyDisjointWith p2, x p1 y, x p2 y  →  inconsistency
 * - prp-adp:   AllDisjointProperties members list, x p1 y, x p2 y  →  inconsistency
 * - prp-spo2:  p propertyChainAxiom list, chain steps  →  direct triple
 * - scm-chain-trans: p propertyChainAxiom [p, p]  →  p type TransitiveProperty
 * - prp-key:   c hasKey list, x type c, y type c, all key values equal  →  x sameAs y
 * - prp-npa1:  NegativePropertyAssertion + matching triple  →  inconsistency
 * - prp-npa2:  NegativePropertyAssertion + matching data value  →  inconsistency
 *
 * @see https://www.w3.org/TR/owl2-profiles/#tab-rules-properties
 */
export function* propertyJoin(index: QuadIndex): Iterable<InferenceResult> {
    // prp-fp: p FunctionalProperty, x p y1, x p y2 → y1 sameAs y2
    for (const [propertyIri] of index.byPS.get(RDF.type) ?? []) {
        if (!index.has(RDF.type, propertyIri, OWL.FunctionalProperty)) continue;

        const bySubject = index.byPS.get(propertyIri);

        if (!bySubject) continue;

        for (const [subjectKey, objects] of bySubject) {
            const subjectTerm = index.getSubjectTerm(subjectKey);
            const objectArray = [...objects];

            for (let i = 0; i < objectArray.length; i++) {
                for (let j = i + 1; j < objectArray.length; j++) {
                    const firstAssertion = makeTriple(subjectTerm, namedNode(propertyIri), objectArray[i]);
                    const secondAssertion = makeTriple(subjectTerm, namedNode(propertyIri), objectArray[j]);

                    // dt-diff: if both are literals they denote distinct values → inconsistency
                    if (objectArray[i].termType === 'Literal' && objectArray[j].termType === 'Literal') {
                        yield infer(
                            makeTriple(owl.Thing, rdfs.subClassOf, owl.Nothing),
                            'dt-diff',
                            makeTriple(namedNode(propertyIri), rdf.type, namedNode(OWL.FunctionalProperty)),
                            firstAssertion,
                            secondAssertion,
                        );
                    } else {
                        yield infer(
                            makeTriple(objectArray[i] as rdfjs.Quad_Subject, owl.sameAs, objectArray[j]),
                            'prp-fp',
                            makeTriple(namedNode(propertyIri), rdf.type, namedNode(OWL.FunctionalProperty)),
                            firstAssertion,
                            secondAssertion,
                        );
                    }
                }
            }
        }
    }

    // prp-fp contrapositive: p FunctionalProperty, Y1 p X1, Y2 p X2, X1 differentFrom X2 → Y1 differentFrom Y2
    for (const [propertyIri] of index.byPS.get(RDF.type) ?? []) {
        if (!index.has(RDF.type, propertyIri, OWL.FunctionalProperty)) continue;

        const bySubject = index.byPS.get(propertyIri);

        if (!bySubject) continue;

        const entries = [...bySubject.entries()];

        for (let i = 0; i < entries.length; i++) {
            const [y1Key, x1Set] = entries[i];

            for (let j = i + 1; j < entries.length; j++) {
                const [y2Key, x2Set] = entries[j];

                for (const x1 of x1Set) {
                    for (const x2 of x2Set) {
                        const diffTriple = index.has(OWL.differentFrom, QuadIndex.getTermKey(x1), QuadIndex.getTermKey(x2))
                            ? makeTriple(x1 as rdfjs.Quad_Subject, owl.differentFrom, x2)
                            : index.has(OWL.differentFrom, QuadIndex.getTermKey(x2), QuadIndex.getTermKey(x1))
                                ? makeTriple(x2 as rdfjs.Quad_Subject, owl.differentFrom, x1)
                                : null;

                        if (diffTriple) {
                            yield infer(
                                makeTriple(index.getSubjectTerm(y1Key), owl.differentFrom, index.getSubjectTerm(y2Key)),
                                'prp-fp-dif',
                                makeTriple(namedNode(propertyIri), rdf.type, namedNode(OWL.FunctionalProperty)),
                                makeTriple(index.getSubjectTerm(y1Key), namedNode(propertyIri), x1),
                                makeTriple(index.getSubjectTerm(y2Key), namedNode(propertyIri), x2),
                                diffTriple,
                            );
                        }
                    }
                }
            }
        }
    }

    // prp-ifp: p InverseFunctionalProperty, y1 p x, y2 p x → y1 sameAs y2
    for (const [propertyIri] of index.byPS.get(RDF.type) ?? []) {
        if (!index.has(RDF.type, propertyIri, OWL.InverseFunctionalProperty)) continue;

        const byObject = index.byPO.get(propertyIri);

        if (!byObject) continue;

        for (const [objectKey, subjects] of byObject) {
            const subjectArray = [...subjects];
            const objectTerm = findObjectTerm(index, propertyIri, subjectArray[0], objectKey);

            for (let i = 0; i < subjectArray.length; i++) {
                for (let j = i + 1; j < subjectArray.length; j++) {
                    yield infer(
                        makeTriple(subjectArray[i] as rdfjs.Quad_Subject, owl.sameAs, subjectArray[j] as rdfjs.Quad_Object),
                        'prp-ifp',
                        makeTriple(subjectArray[i] as rdfjs.Quad_Subject, namedNode(propertyIri), objectTerm),
                        makeTriple(subjectArray[j] as rdfjs.Quad_Subject, namedNode(propertyIri), objectTerm),
                    );
                }
            }
        }
    }

    // prp-trp: p TransitiveProperty, x p y, y p z → x p z
    for (const [propertyIri] of index.byPS.get(RDF.type) ?? []) {
        if (!index.has(RDF.type, propertyIri, OWL.TransitiveProperty)) continue;

        const bySubject = index.byPS.get(propertyIri);

        if (!bySubject) continue;

        const propertyTerm = namedNode(propertyIri);

        for (const [subjectKey, intermediates] of bySubject) {
            const subjectTerm = index.getSubjectTerm(subjectKey);

            for (const intermediate of intermediates) {
                for (const transitiveTarget of index.getObjects(propertyIri, QuadIndex.getTermKey(intermediate))) {
                    if (QuadIndex.getTermKey(transitiveTarget) !== subjectKey) {
                        yield infer(
                            makeTriple(subjectTerm, propertyTerm, transitiveTarget),
                            'prp-trp',
                            makeTriple(subjectTerm, propertyTerm, intermediate),
                            makeTriple(intermediate as rdfjs.Quad_Subject, propertyTerm, transitiveTarget),
                        );
                    }
                }
            }
        }
    }

    // prp-asyp: p AsymmetricProperty, x p y, y p x → inconsistency
    for (const [propertyIri] of index.byPS.get(RDF.type) ?? []) {
        if (!index.has(RDF.type, propertyIri, OWL.AsymmetricProperty)) continue;

        const bySubject = index.byPS.get(propertyIri);

        if (!bySubject) continue;

        for (const [subjectKey, objects] of bySubject) {
            for (const object of objects) {
                if (index.has(propertyIri, QuadIndex.getTermKey(object), subjectKey)) {
                    const subjectTerm = index.getSubjectTerm(subjectKey);

                    yield infer(
                        makeTriple(owl.Thing, rdfs.subClassOf, owl.Nothing),
                        'prp-asyp',
                        makeTriple(subjectTerm, namedNode(propertyIri), object),
                        makeTriple(object as rdfjs.Quad_Subject, namedNode(propertyIri), subjectTerm),
                    );
                }
            }
        }
    }

    // prp-pdw: p1 propertyDisjointWith p2, x p1 y, x p2 z
    //   → inconsistency if y = z (same object in both relations)
    //   → y differentFrom z if y ≠ z (objects in disjoint relations must be distinct)
    for (const [firstPropertyIri, disjointProperties] of index.byPS.get(OWL.propertyDisjointWith) ?? []) {
        for (const disjointProperty of disjointProperties) {
            const secondPropertyIri = disjointProperty.value;
            const bySubjectForFirst = index.byPS.get(firstPropertyIri);

            if (!bySubjectForFirst) continue;

            for (const [subjectKey, firstObjects] of bySubjectForFirst) {
                const secondObjects = index.byPS.get(secondPropertyIri)?.get(subjectKey);

                if (!secondObjects) continue;

                for (const firstObject of firstObjects) {
                    for (const secondObject of secondObjects) {
                        if (firstObject.equals(secondObject)) {
                            yield infer(
                                makeTriple(owl.Thing, rdfs.subClassOf, owl.Nothing),
                                'prp-pdw',
                                makeTriple(namedNode(firstPropertyIri), namedNode(OWL.propertyDisjointWith), namedNode(secondPropertyIri)),
                                makeTriple(index.getSubjectTerm(subjectKey), namedNode(firstPropertyIri), firstObject),
                                makeTriple(index.getSubjectTerm(subjectKey), namedNode(secondPropertyIri), secondObject),
                            );
                        } else if (
                            (firstObject.termType === 'NamedNode' || firstObject.termType === 'BlankNode') &&
                            (secondObject.termType === 'NamedNode' || secondObject.termType === 'BlankNode')
                        ) {
                            yield infer(
                                makeTriple(firstObject as rdfjs.Quad_Subject, owl.differentFrom, secondObject),
                                'prp-pdw',
                                makeTriple(namedNode(firstPropertyIri), namedNode(OWL.propertyDisjointWith), namedNode(secondPropertyIri)),
                                makeTriple(index.getSubjectTerm(subjectKey), namedNode(firstPropertyIri), firstObject),
                                makeTriple(index.getSubjectTerm(subjectKey), namedNode(secondPropertyIri), secondObject),
                            );
                        }
                    }
                }
            }
        }
    }

    // prp-adp: AllDisjointProperties members list
    for (const [allDisjointKey, listHeadNodes] of index.byPS.get(OWL.members) ?? []) {
        if (!index.has(RDF.type, allDisjointKey, OWL.AllDisjointProperties)) continue;

        for (const listHeadNode of listHeadNodes) {
            const memberProperties = walkRdfList(QuadIndex.getTermKey(listHeadNode), index);

            for (let i = 0; i < memberProperties.length; i++) {
                for (let j = i + 1; j < memberProperties.length; j++) {
                    const firstPropertyIri  = memberProperties[i].value;
                    const secondPropertyIri = memberProperties[j].value;
                    const bySubjectForFirst = index.byPS.get(firstPropertyIri);

                    if (!bySubjectForFirst) continue;

                    for (const [subjectKey, firstObjects] of bySubjectForFirst) {
                        const secondObjects = index.byPS.get(secondPropertyIri)?.get(subjectKey);

                        if (!secondObjects) continue;

                        for (const firstObject of firstObjects) {
                            for (const secondObject of secondObjects) {
                                if (firstObject.equals(secondObject)) {
                                    yield infer(
                                        makeTriple(owl.Thing, rdfs.subClassOf, owl.Nothing),
                                        'prp-adp',
                                        makeTriple(index.getSubjectTerm(allDisjointKey), rdf.type, namedNode(OWL.AllDisjointProperties)),
                                        makeTriple(index.getSubjectTerm(allDisjointKey), namedNode(OWL.members), listHeadNode),
                                        makeTriple(index.getSubjectTerm(subjectKey), namedNode(firstPropertyIri), firstObject),
                                        makeTriple(index.getSubjectTerm(subjectKey), namedNode(secondPropertyIri), secondObject),
                                    );
                                } else if (
                                    (firstObject.termType === 'NamedNode' || firstObject.termType === 'BlankNode') &&
                                    (secondObject.termType === 'NamedNode' || secondObject.termType === 'BlankNode')
                                ) {
                                    yield infer(
                                        makeTriple(firstObject as rdfjs.Quad_Subject, owl.differentFrom, secondObject),
                                        'prp-adp',
                                        makeTriple(index.getSubjectTerm(allDisjointKey), rdf.type, namedNode(OWL.AllDisjointProperties)),
                                        makeTriple(index.getSubjectTerm(allDisjointKey), namedNode(OWL.members), listHeadNode),
                                        makeTriple(index.getSubjectTerm(subjectKey), namedNode(firstPropertyIri), firstObject),
                                        makeTriple(index.getSubjectTerm(subjectKey), namedNode(secondPropertyIri), secondObject),
                                    );
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // prp-ifp contrapositive: p InverseFunctionalProperty, Y1 p X1, Y2 p X2, Y1 differentFrom Y2 → X1 differentFrom X2
    for (const [propertyIri] of index.byPS.get(RDF.type) ?? []) {
        if (!index.has(RDF.type, propertyIri, OWL.InverseFunctionalProperty)) continue;

        const byObject = index.byPO.get(propertyIri);

        if (!byObject) continue;

        const entries = [...byObject.entries()];

        for (let i = 0; i < entries.length; i++) {
            const [x1Key, y1Set] = entries[i];

            for (let j = i + 1; j < entries.length; j++) {
                const [x2Key, y2Set] = entries[j];

                for (const y1 of y1Set) {
                    for (const y2 of y2Set) {
                        const diffTriple = index.has(OWL.differentFrom, QuadIndex.getTermKey(y1), QuadIndex.getTermKey(y2))
                            ? makeTriple(y1 as rdfjs.Quad_Subject, owl.differentFrom, y2)
                            : index.has(OWL.differentFrom, QuadIndex.getTermKey(y2), QuadIndex.getTermKey(y1))
                                ? makeTriple(y2 as rdfjs.Quad_Subject, owl.differentFrom, y1)
                                : null;

                        if (diffTriple) {
                            const x1 = findObjectTerm(index, propertyIri, y1, x1Key);
                            const x2 = findObjectTerm(index, propertyIri, y2, x2Key);

                            yield infer(
                                makeTriple(x1 as rdfjs.Quad_Subject, owl.differentFrom, x2),
                                'prp-ifp-dif',
                                makeTriple(y1 as rdfjs.Quad_Subject, namedNode(propertyIri), x1),
                                makeTriple(y2 as rdfjs.Quad_Subject, namedNode(propertyIri), x2),
                                diffTriple,
                            );
                        }
                    }
                }
            }
        }
    }

    // prp-spo2: p propertyChainAxiom list, chain steps → direct triple
    for (const [propertyIri, listHeadNodes] of index.byPS.get(OWL.propertyChainAxiom) ?? []) {
        const propertyTerm = namedNode(propertyIri);

        for (const listHeadNode of listHeadNodes) {
            const chainProperties = walkRdfList(QuadIndex.getTermKey(listHeadNode), index);

            if (chainProperties.length < 2) continue;

            for (const start of (index.byPS.get(chainProperties[0].value) ?? new Map())) {
                const [startSubjectKey] = start as [string, Set<rdfjs.Quad_Object>];
                const startSubject = index.getSubjectTerm(startSubjectKey);
                const reachableEnds = followPropertyChainWithPath(startSubject, chainProperties.map(chainProperty => chainProperty.value), 0, index);

                for (const { end, path } of reachableEnds) {
                    yield infer(
                        makeTriple(startSubject, propertyTerm, end),
                        'prp-spo2',
                        makeTriple(propertyTerm, namedNode(OWL.propertyChainAxiom), listHeadNode),
                        ...path,
                    );
                }
            }
        }
    }

    // scm-chain-trans: p propertyChainAxiom [p, p] → p rdf:type owl:TransitiveProperty
    for (const [propertyIri, listHeadNodes] of index.byPS.get(OWL.propertyChainAxiom) ?? []) {
        for (const listHeadNode of listHeadNodes) {
            const chain = walkRdfList(QuadIndex.getTermKey(listHeadNode), index);

            if (chain.length === 2 && QuadIndex.getTermKey(chain[0]) === propertyIri && QuadIndex.getTermKey(chain[1]) === propertyIri) {
                yield infer(
                    makeTriple(namedNode(propertyIri), rdf.type, owl.TransitiveProperty),
                    'scm-chain-trans',
                    makeTriple(namedNode(propertyIri), namedNode(OWL.propertyChainAxiom), listHeadNode),
                );
            }
        }
    }

    // prp-key: c hasKey list, x type c, y type c, all key values equal → x sameAs y
    for (const [classKey, listHeadNodes] of index.byPS.get(OWL.hasKey) ?? []) {
        for (const listHeadNode of listHeadNodes) {
            const keyProperties = walkRdfList(QuadIndex.getTermKey(listHeadNode), index).map(keyProperty => keyProperty.value);
            const instances     = [...(index.getSubjects(RDF.type, classKey))];

            for (let i = 0; i < instances.length; i++) {
                for (let j = i + 1; j < instances.length; j++) {
                    const firstInstance  = instances[i];
                    const secondInstance = instances[j];

                    if (allKeyValuesMatch(QuadIndex.getTermKey(firstInstance), QuadIndex.getTermKey(secondInstance), keyProperties, index)) {
                        const classTerm = index.getSubjectTerm(classKey);

                        yield infer(
                            makeTriple(firstInstance, owl.sameAs, secondInstance as rdfjs.Quad_Object),
                            'prp-key',
                            makeTriple(classTerm, namedNode(OWL.hasKey), listHeadNode),
                            makeTriple(firstInstance, rdf.type, classTerm),
                            makeTriple(secondInstance, rdf.type, classTerm),
                        );
                    }
                }
            }
        }
    }

    // prp-npa1: NegativePropertyAssertion + actual triple → inconsistency
    for (const [assertionKey] of index.byPS.get(RDF.type) ?? []) {
        if (!index.has(RDF.type, assertionKey, OWL.NegativePropertyAssertion)) continue;

        const assertionTerm = index.getSubjectTerm(assertionKey);

        for (const sourceIndividual of index.getObjects(OWL.sourceIndividual, assertionKey)) {
            for (const assertionProperty of index.getObjects(OWL.assertionProperty, assertionKey)) {
                for (const targetIndividual of index.getObjects(OWL.targetIndividual, assertionKey)) {
                    if (index.has(assertionProperty.value, QuadIndex.getTermKey(sourceIndividual), QuadIndex.getTermKey(targetIndividual))) {
                        yield infer(
                            makeTriple(owl.Thing, rdfs.subClassOf, owl.Nothing),
                            'prp-npa1',
                            makeTriple(assertionTerm, rdf.type, namedNode(OWL.NegativePropertyAssertion)),
                            makeTriple(assertionTerm, namedNode(OWL.sourceIndividual), sourceIndividual),
                            makeTriple(assertionTerm, namedNode(OWL.assertionProperty), assertionProperty),
                            makeTriple(assertionTerm, namedNode(OWL.targetIndividual), targetIndividual),
                            makeTriple(sourceIndividual as rdfjs.Quad_Subject, assertionProperty as rdfjs.Quad_Predicate, targetIndividual),
                        );
                    }
                }

                for (const targetValue of index.getObjects(OWL.targetValue, assertionKey)) {
                    if (index.has(assertionProperty.value, QuadIndex.getTermKey(sourceIndividual), QuadIndex.getTermKey(targetValue))) {
                        yield infer(
                            makeTriple(owl.Thing, rdfs.subClassOf, owl.Nothing),
                            'prp-npa2',
                            makeTriple(assertionTerm, rdf.type, namedNode(OWL.NegativePropertyAssertion)),
                            makeTriple(assertionTerm, namedNode(OWL.sourceIndividual), sourceIndividual),
                            makeTriple(assertionTerm, namedNode(OWL.assertionProperty), assertionProperty),
                            makeTriple(assertionTerm, namedNode(OWL.targetValue), targetValue),
                            makeTriple(sourceIndividual as rdfjs.Quad_Subject, assertionProperty as rdfjs.Quad_Predicate, targetValue),
                        );
                    }
                }
            }
        }
    }
}

/**
 * Yield axiomatic type triples for OWL 2 RL built-in annotation properties (prp-ap).
 *
 * @see https://www.w3.org/TR/owl2-profiles/#tab-rules-properties
 */
export function* propertyAxioms(): Iterable<rdfjs.Quad> {
    for (const uri of BUILTIN_ANNOTATION_PROPERTIES) {
        yield DataFactory.quad(namedNode(uri), rdf.type, owl.AnnotationProperty);
    }
    // owl:differentFrom is declared symmetric in the OWL 2 meta-ontology.
    // This lets prp-symp automatically derive symmetry of differentFrom.
    yield DataFactory.quad(owl.differentFrom, rdf.type, owl.SymmetricProperty);
}

/**
 * Finds the object term with the given key among the objects a subject has for a property.
 *
 * @param index The index to search.
 * @param propertyIri The property IRI.
 * @param subject A subject that has the object for the property.
 * @param objectKey The key of the object.
 * @returns The object term.
 */
function findObjectTerm(index: QuadIndex, propertyIri: string, subject: rdfjs.Term, objectKey: string): rdfjs.Quad_Object {
    const objects = index.getObjects(propertyIri, QuadIndex.getTermKey(subject));

    return [...objects].find(object => QuadIndex.getTermKey(object) === objectKey)!;
}

function walkRdfList(listHeadKey: string, index: QuadIndex): rdfjs.Quad_Object[] {
    const firstNodes = index.getObjects(RDF.first, listHeadKey);

    if (firstNodes.size === 0) return [];

    const [first] = firstNodes;
    const restNodes = index.getObjects(RDF.rest, listHeadKey);

    if (restNodes.size === 0) return [first];

    const [rest] = restNodes;

    if (QuadIndex.getTermKey(rest) === RDF.nil) return [first];

    return [first, ...walkRdfList(QuadIndex.getTermKey(rest), index)];
}

function* followPropertyChainWithPath(
    current: rdfjs.Quad_Subject,
    chainPropertyIris: string[],
    step: number,
    index: QuadIndex,
    path: rdfjs.Quad[] = [],
): Iterable<{ end: rdfjs.Quad_Object; path: rdfjs.Quad[] }> {
    const stepProperty = namedNode(chainPropertyIris[step]);
    const nextNodes = index.getObjects(chainPropertyIris[step], QuadIndex.getTermKey(current));

    if (step === chainPropertyIris.length - 1) {
        // Last step: yield each reachable end node with full chain evidence.
        for (const end of nextNodes) {
            yield {
                end,
                path: [...path, makeTriple(current, stepProperty, end)],
            };
        }

        return;
    }

    for (const next of nextNodes) {
        yield* followPropertyChainWithPath(
            next as rdfjs.Quad_Subject,
            chainPropertyIris,
            step + 1,
            index,
            [...path, makeTriple(current, stepProperty, next)],
        );
    }
}

function allKeyValuesMatch(firstInstanceKey: string, secondInstanceKey: string, keyPropertyIris: string[], index: QuadIndex): boolean {
    for (const keyPropertyIri of keyPropertyIris) {
        const firstValues  = index.getObjects(keyPropertyIri, firstInstanceKey);
        const secondValues = index.getObjects(keyPropertyIri, secondInstanceKey);

        if (firstValues.size === 0 || secondValues.size === 0) return false;

        let matched = false;

        for (const firstValue of firstValues) {
            for (const secondValue of secondValues) {
                if (firstValue.equals(secondValue)) {
                    matched = true;
                    break;
                }
            }

            if (matched) break;
        }

        if (!matched) return false;
    }

    return true;
}

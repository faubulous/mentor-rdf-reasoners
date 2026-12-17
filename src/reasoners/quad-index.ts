import * as rdfjs from '@rdfjs/types';
import { termToString } from 'rdf-string';

/**
 * A multi-dimensional index over RDF quads for O(1) pattern lookups.
 * The index is used by the semi-naive fixpoint engine to perform joins
 * efficiently without scanning the full working store.
 *
 * Subjects and objects are keyed by {@link QuadIndex.getTermKey}, so that terms
 * of different kinds with the same value stay apart. Predicates are IRIs and are
 * keyed by themselves.
 */
export class QuadIndex {
    /**
     * Returns the key under which the index stores a term: its `termToString` key
     * from `rdf-string`. An IRI is keyed by itself, a blank node as `_:label`, a
     * literal as `"value"^^datatype` or `"value"@language`.
     *
     * Keys of other terms than IRIs are cached per term object, because rules look
     * up the same terms many times and rebuilding the key strings is costly.
     * @param term The term.
     * @returns The key of the term.
     */
    static getTermKey(term: rdfjs.Term): string {
        if (term.termType === 'NamedNode') {
            return term.value;
        }

        let key = _termKeys.get(term);

        if (key === undefined) {
            key = termToString(term);

            _termKeys.set(term, key);
        }

        return key;
    }

    /**
     * Maps: predicate → subject → objects
     */
    readonly byPS = new Map<string, Map<string, Set<rdfjs.Quad_Object>>>();

    /**
     * Maps: predicate → object → subjects
     */
    readonly byPO = new Map<string, Map<string, Set<rdfjs.Quad_Subject>>>();

    /**
     * Maps: subject → predicate → objects
     */
    readonly bySP = new Map<string, Map<string, Set<rdfjs.Quad_Object>>>();

    /**
     * Maps: object → predicate → subjects
     */
    readonly byOP = new Map<string, Map<string, Set<rdfjs.Quad_Subject>>>();

    /**
     * Maps: subject key → subject term (for term recovery in pairs())
     */
    private readonly byST = new Map<string, rdfjs.Quad_Subject>();

    /**
     * Add a quad to the index.
     * @param quad The quad to add.
     * @returns `true` if the quad was added, `false` if it was already present.
     */
    add(quad: rdfjs.Quad): boolean {
        const s = QuadIndex.getTermKey(quad.subject);
        const p = quad.predicate.value;
        const o = quad.object;
        const ov = QuadIndex.getTermKey(o);

        this._setSubjectTermIfMissing(s, quad.subject);

        const objectsByPredicateAndSubject = this._getNestedSet(this.byPS, p, s);

        if (this._containsTerm(objectsByPredicateAndSubject, o)) {
            return false;
        } else {
            objectsByPredicateAndSubject.add(o);

            this._getNestedSet(this.byPO, p, ov).add(quad.subject);
            this._getNestedSet(this.bySP, s, p).add(o);
            this._getNestedSet(this.byOP, ov, p).add(quad.subject);

            return true;
        }
    }

    /**
     * Look up all objects for a given predicate + subject.
     * @param predicate The predicate to look up.
     * @param subjectKey The key of the subject.
     * @returns A read-only set of objects.
     */
    getObjects(predicate: string, subjectKey: string): ReadonlySet<rdfjs.Quad_Object> {
        return this.byPS.get(predicate)?.get(subjectKey) ?? _empty;
    }

    /**
     * Look up all subjects for a given predicate + object.
     * @param predicate The predicate to look up.
     * @param objectKey The key of the object.
     * @returns A read-only set of subjects.
     */
    getSubjects(predicate: string, objectKey: string): ReadonlySet<rdfjs.Quad_Subject> {
        return this.byPO.get(predicate)?.get(objectKey) ?? _emptySubjects;
    }

    /**
     * Look up all objects a subject has for a given predicate.
     * @param subjectKey The key of the subject.
     * @param predicate The predicate to look up.
     * @returns A read-only set of objects.
     */
    getObjectsForSubject(subjectKey: string, predicate: string): ReadonlySet<rdfjs.Quad_Object> {
        return this.bySP.get(subjectKey)?.get(predicate) ?? _empty;
    }

    /**
     * Look up all subjects that have a given object for a given predicate.
     * @param objectKey The key of the object.
     * @param predicate The predicate to look up.
     * @returns A read-only set of subjects.
     */
    getSubjectsForObject(objectKey: string, predicate: string): ReadonlySet<rdfjs.Quad_Subject> {
        return this.byOP.get(objectKey)?.get(predicate) ?? _emptySubjects;
    }

    /**
     * Look up the subject term for a subject key, such as a key of {@link byPS}.
     * @param subjectKey The key of a subject in the index.
     * @returns The subject term.
     * @throws Error if no quad in the index has this subject.
     */
    getSubjectTerm(subjectKey: string): rdfjs.Quad_Subject {
        const term = this.byST.get(subjectKey);

        if (term === undefined) {
            throw new Error(`No subject with the key ${subjectKey} in the index.`);
        }

        return term;
    }

    /**
     * Iterate all (subject, object) pairs for a given predicate.
     * @param predicate The predicate to look up.
     * @returns An iterable of (subject, object) pairs.
     */
    *pairs(predicate: string): Iterable<[rdfjs.Quad_Subject, rdfjs.Quad_Object]> {
        const subjects = this.byPS.get(predicate);

        if (!subjects) {
            return;
        }

        for (const [subjectKey, objects] of subjects) {
            const subjectTerm = this.getSubjectTerm(subjectKey);

            for (const o of objects) {
                yield [subjectTerm, o];
            }
        }
    }

    /**
     * Check if the index contains a triple with this predicate, subject, and object.
     * @param predicate The predicate to look up.
     * @param subjectKey The key of the subject.
     * @param objectKey The key of the object.
     * @returns `true` if the triple is present, `false` otherwise.
     */
    has(predicate: string, subjectKey: string, objectKey: string): boolean {
        const objects = this.byPS.get(predicate)?.get(subjectKey);

        if (!objects) {
            return false;
        }

        for (const o of objects) {
            if (QuadIndex.getTermKey(o) === objectKey) {
                return true;
            }
        }

        return false;
    }

    /**
     * Check whether a set of objects contains a term equal to the given one.
     * @param objects The objects to search.
     * @param term The term to look for.
     * @returns `true` if the set contains an equal term.
     */
    private _containsTerm(objects: ReadonlySet<rdfjs.Quad_Object>, term: rdfjs.Quad_Object): boolean {
        for (const o of objects) {
            if (o.equals(term)) {
                return true;
            }
        }

        return false;
    }

    private _setSubjectTermIfMissing(subjectKey: string, subject: rdfjs.Quad_Subject): void {
        if (!this.byST.has(subjectKey)) {
            this.byST.set(subjectKey, subject);
        }
    }

    private _getNestedSet<K1, K2, TValue>(
        index: Map<K1, Map<K2, Set<TValue>>>,
        key1: K1,
        key2: K2,
    ): Set<TValue> {
        const levelTwo = this._getOrCreate(index, key1, () => new Map<K2, Set<TValue>>());

        return this._getOrCreate(levelTwo, key2, () => new Set<TValue>());
    }

    private _getOrCreate<K, V>(map: Map<K, V>, key: K, create: () => V): V {
        const existing = map.get(key);

        if (existing !== undefined) {
            return existing;
        }

        const created = create();

        map.set(key, created);

        return created;
    }
}

/**
 * Caches the keys of terms other than IRIs, see {@link QuadIndex.getTermKey}.
 */
const _termKeys = new WeakMap<rdfjs.Term, string>();

/**
 * A read-only empty set of objects, used as a default return 
 * value for lookups that yield no results.
 */
const _empty: ReadonlySet<rdfjs.Quad_Object> = new Set();

/**
 * A read-only empty set of subjects, used as a default return 
 * value for lookups that yield no results.
 */
const _emptySubjects: ReadonlySet<rdfjs.Quad_Subject> = new Set();
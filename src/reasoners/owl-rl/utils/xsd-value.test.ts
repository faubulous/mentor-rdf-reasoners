/**
 * Unit tests for the XSD value-space utilities.
 */
import { describe, it, expect } from 'vitest';
import DataFactory from '@rdfjs/data-model';
import type * as rdfjs from '@rdfjs/types';
import {
    areTypesDisjoint,
    getValueSpaceFamily,
    parsedValuesEqual,
    parseXsdValue,
    xsdValuesDiffer,
    xsdValuesEqual,
} from './xsd-value.js';

const { literal, namedNode } = DataFactory;

const XSD = 'http://www.w3.org/2001/XMLSchema#';
const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';

/**
 * Creates a literal with the given lexical form and datatype IRI.
 *
 * @param value The lexical form.
 * @param datatypeIri The full datatype IRI.
 * @returns The typed literal.
 */
function typed(value: string, datatypeIri: string): rdfjs.Literal {
    return literal(value, namedNode(datatypeIri));
}

/**
 * Creates a literal with the given lexical form and an XSD datatype.
 *
 * @param value The lexical form.
 * @param localName The local name of the XSD datatype, e.g. `integer`.
 * @returns The typed literal.
 */
function xsd(value: string, localName: string): rdfjs.Literal {
    return typed(value, XSD + localName);
}

describe('getValueSpaceFamily', () => {
    it('returns the family of a supported datatype', () => {
        expect(getValueSpaceFamily(XSD + 'unsignedByte')).toBe('integer');
        expect(getValueSpaceFamily(XSD + 'dateTimeStamp')).toBe('dateTime');
        expect(getValueSpaceFamily(RDF + 'PlainLiteral')).toBe('plainLiteral');
    });

    it('returns undefined for an unsupported datatype', () => {
        expect(getValueSpaceFamily('http://www.w3.org/2000/01/rdf-schema#Literal')).toBeUndefined();
    });
});

describe('areTypesDisjoint', () => {
    it('treats a datatype as not disjoint with itself', () => {
        expect(areTypesDisjoint(XSD + 'string', XSD + 'string')).toBe(false);
    });

    it('treats unsupported datatypes as not disjoint', () => {
        expect(areTypesDisjoint('urn:unknown', XSD + 'string')).toBe(false);
        expect(areTypesDisjoint(XSD + 'string', 'urn:unknown')).toBe(false);
    });

    it('detects integer subtypes with non-overlapping ranges in either order', () => {
        expect(areTypesDisjoint(XSD + 'negativeInteger', XSD + 'nonNegativeInteger')).toBe(true);
        expect(areTypesDisjoint(XSD + 'positiveInteger', XSD + 'nonPositiveInteger')).toBe(true);
    });

    it('treats overlapping integer subtypes as not disjoint', () => {
        expect(areTypesDisjoint(XSD + 'int', XSD + 'short')).toBe(false);
    });

    it('treats datatypes of the same non-integer family as not disjoint', () => {
        expect(areTypesDisjoint(XSD + 'string', XSD + 'token')).toBe(false);
    });

    it('treats the numeric tower as not disjoint', () => {
        expect(areTypesDisjoint(XSD + 'integer', XSD + 'double')).toBe(false);
        expect(areTypesDisjoint(XSD + 'decimal', XSD + 'float')).toBe(false);
    });

    it('detects datatypes of different families as disjoint', () => {
        expect(areTypesDisjoint(XSD + 'integer', XSD + 'string')).toBe(true);
        expect(areTypesDisjoint(XSD + 'boolean', XSD + 'double')).toBe(true);
        expect(areTypesDisjoint(XSD + 'boolean', XSD + 'date')).toBe(true);
    });
});

describe('parseXsdValue', () => {
    it('returns null for a literal without a datatype', () => {
        const untyped = { termType: 'Literal', value: 'x', language: '', datatype: undefined } as unknown as rdfjs.Literal;

        expect(parseXsdValue(untyped)).toBeNull();
    });

    it('returns null for an unsupported datatype', () => {
        expect(parseXsdValue(literal('x', 'en'))).toBeNull();
    });

    it('returns null for the RDF special literal families', () => {
        expect(parseXsdValue(typed('x@en', RDF + 'PlainLiteral'))).toBeNull();
        expect(parseXsdValue(typed('<a/>', RDF + 'XMLLiteral'))).toBeNull();
    });

    it('parses integers, including a leading plus sign and surrounding whitespace', () => {
        expect(parseXsdValue(xsd(' +42 ', 'integer'))).toEqual({ kind: 'integer', n: 42n });
        expect(parseXsdValue(xsd('-7', 'byte'))).toEqual({ kind: 'integer', n: -7n });
    });

    it('rejects integers outside the bounds of their subtype', () => {
        expect(parseXsdValue(xsd('128', 'byte'))).toBeNull();
        expect(parseXsdValue(xsd('-1', 'nonNegativeInteger'))).toBeNull();
        expect(parseXsdValue(xsd('1', 'negativeInteger'))).toBeNull();
    });

    it('rejects an invalid integer lexical form', () => {
        expect(parseXsdValue(xsd('1.5', 'integer'))).toBeNull();
    });

    it('parses decimals and rejects invalid ones', () => {
        expect(parseXsdValue(xsd('+1.50', 'decimal'))).toEqual({ kind: 'decimal', n: '1.50' });
        expect(parseXsdValue(xsd('1.', 'decimal'))).toBeNull();
    });

    it('parses the special float and double values', () => {
        expect(parseXsdValue(xsd('INF', 'float'))).toEqual({ kind: 'float', n: Infinity });
        expect(parseXsdValue(xsd('+INF', 'float'))).toEqual({ kind: 'float', n: Infinity });
        expect(parseXsdValue(xsd('-INF', 'double'))).toEqual({ kind: 'double', n: -Infinity });
        expect(parseXsdValue(xsd('NaN', 'double'))).toEqual({ kind: 'double', n: NaN });
    });

    it('parses finite floats and doubles', () => {
        expect(parseXsdValue(xsd('1.5e2', 'float'))).toEqual({ kind: 'float', n: 150 });
        expect(parseXsdValue(xsd('-0', 'double'))).toEqual({ kind: 'double', n: -0 });
    });

    it('rejects float and double forms that are not XSD lexical forms', () => {
        expect(parseXsdValue(xsd('Infinity', 'float'))).toBeNull();
        expect(parseXsdValue(xsd('abc', 'double'))).toBeNull();
    });

    it('parses all boolean lexical forms and rejects others', () => {
        expect(parseXsdValue(xsd('true', 'boolean'))).toEqual({ kind: 'boolean', n: true });
        expect(parseXsdValue(xsd('1', 'boolean'))).toEqual({ kind: 'boolean', n: true });
        expect(parseXsdValue(xsd('false', 'boolean'))).toEqual({ kind: 'boolean', n: false });
        expect(parseXsdValue(xsd('0', 'boolean'))).toEqual({ kind: 'boolean', n: false });
        expect(parseXsdValue(xsd('yes', 'boolean'))).toBeNull();
    });

    it('keeps string and anyURI lexical forms', () => {
        expect(parseXsdValue(xsd(' a ', 'token'))).toEqual({ kind: 'string', n: ' a ' });
        expect(parseXsdValue(xsd('urn:x', 'anyURI'))).toEqual({ kind: 'anyURI', n: 'urn:x' });
    });

    it('normalises binary lexical forms', () => {
        expect(parseXsdValue(xsd('0fa1', 'hexBinary'))).toEqual({ kind: 'binary', n: '0FA1' });
        expect(parseXsdValue(xsd('AQ ID', 'base64Binary'))).toEqual({ kind: 'binary', n: 'AQID' });
    });

    it('keeps temporal lexical forms', () => {
        for (const localName of ['date', 'time', 'dateTime', 'duration', 'gYear', 'gMonth', 'gDay', 'gYearMonth', 'gMonthDay']) {
            expect(parseXsdValue(xsd('lexical', localName))).toEqual({ kind: 'temporal', n: 'lexical' });
        }
    });
});

describe('xsdValuesEqual and xsdValuesDiffer', () => {
    it('cannot compare literals with an invalid or unsupported value', () => {
        expect(xsdValuesEqual(xsd('x', 'integer'), xsd('1', 'integer'))).toBeNull();
        expect(xsdValuesEqual(xsd('1', 'integer'), literal('1', 'en'))).toBeNull();
        expect(xsdValuesDiffer(xsd('x', 'integer'), xsd('1', 'integer'))).toBeNull();
    });

    it('cannot compare literals of different value-space kinds', () => {
        expect(xsdValuesEqual(xsd('1', 'integer'), xsd('1', 'string'))).toBeNull();
    });

    it('compares integers by value across subtypes', () => {
        expect(xsdValuesEqual(xsd('01', 'integer'), xsd('+1', 'byte'))).toBe(true);
        expect(xsdValuesDiffer(xsd('1', 'integer'), xsd('2', 'int'))).toBe(true);
    });

    it('treats two NaN values as the same value', () => {
        expect(xsdValuesEqual(xsd('NaN', 'double'), xsd('NaN', 'double'))).toBe(true);
    });

    it('distinguishes NaN from a number and positive from negative zero', () => {
        expect(xsdValuesEqual(xsd('NaN', 'float'), xsd('1', 'float'))).toBe(false);
        expect(xsdValuesEqual(xsd('0', 'float'), xsd('-0', 'float'))).toBe(false);
        expect(xsdValuesEqual(xsd('1.0', 'float'), xsd('1', 'float'))).toBe(true);
    });

    it('compares other kinds by their normalised value', () => {
        expect(xsdValuesEqual(xsd('0fa1', 'hexBinary'), xsd('0FA1', 'hexBinary'))).toBe(true);
        expect(xsdValuesDiffer(xsd('a', 'string'), xsd('b', 'string'))).toBe(true);
        expect(xsdValuesDiffer(xsd('a', 'string'), xsd('a', 'normalizedString'))).toBe(false);
    });
});

describe('parsedValuesEqual', () => {
    it('never treats values of different kinds as equal', () => {
        expect(parsedValuesEqual({ kind: 'string', n: 'a' }, { kind: 'anyURI', n: 'a' })).toBe(false);
    });
});

/**
 * Unit tests for ReasoningReportGenerator.
 */
import { describe, it, expect } from 'vitest';
import DataFactory from '@rdfjs/data-model';
import type { InferredQuadRecord } from './quad-provenance-record.js';
import { ReasoningReportGenerator } from './reasoning-report-generator.js';

const { namedNode } = DataFactory;
const quad = DataFactory.quad.bind(DataFactory);
const defaultGraph = DataFactory.defaultGraph.bind(DataFactory);

describe('ReasoningReportGenerator', () => {
    it('reports inferred quads with Info severity when no severity policy is given', () => {
        const record = {
            origin: 'inference',
            quad: quad(namedNode('urn:s'), namedNode('urn:p'), namedNode('urn:o')),
            rule: 'custom-rule',
            premises: [],
        } as unknown as InferredQuadRecord;

        const report = new ReasoningReportGenerator().generateAll([record], [], defaultGraph());

        expect(report.consistent).toBe(true);
        expect(report.results[0].severity).toBe('Info');
    });
});

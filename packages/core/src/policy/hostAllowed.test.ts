import { describe, it, expect } from 'vitest';
import { hostAllowed } from './hostAllowed.js';

const cases: Array<{
  input: string;
  allowedHosts: string[];
  expected: boolean;
  label: string;
}> = [
  {
    input: 'https://example.com',
    allowedHosts: ['example.com'],
    expected: true,
    label: 'exact match',
  },
  {
    input: 'https://Example.COM',
    allowedHosts: ['example.com'],
    expected: true,
    label: 'case-insensitive exact match',
  },
  {
    input: 'http://example.com:8080/page',
    allowedHosts: ['example.com'],
    expected: true,
    label: 'ignores port and path',
  },
  {
    input: 'https://sub.example.com',
    allowedHosts: ['*.example.com'],
    expected: true,
    label: 'wildcard matches single subdomain',
  },
  {
    input: 'https://a.b.example.com',
    allowedHosts: ['*.example.com'],
    expected: true,
    label: 'wildcard matches multi-level subdomain',
  },
  {
    input: 'https://example.com',
    allowedHosts: ['*.example.com'],
    expected: false,
    label: 'wildcard does not match bare domain',
  },
  {
    input: 'https://example.com',
    allowedHosts: ['*.example.com', 'example.com'],
    expected: true,
    label: 'bare domain allowed when also listed exactly',
  },
  {
    input: 'https://example.com.evil.io',
    allowedHosts: ['*.example.com'],
    expected: false,
    label: 'rejects look-alike example.com.evil.io',
  },
  {
    input: 'https://examp1e.com',
    allowedHosts: ['example.com'],
    expected: false,
    label: 'rejects look-alike examp1e.com',
  },
  {
    input: 'https://notexample.com',
    allowedHosts: ['example.com'],
    expected: false,
    label: 'rejects look-alike notexample.com',
  },
  {
    input: 'ftp://example.com',
    allowedHosts: ['example.com'],
    expected: false,
    label: 'rejects non-http(s) scheme ftp',
  },
  {
    input: 'ws://example.com',
    allowedHosts: ['example.com'],
    expected: false,
    label: 'rejects non-http(s) scheme ws',
  },
  {
    input: 'https://evil.com',
    allowedHosts: ['example.com'],
    expected: false,
    label: 'rejects host not in list',
  },
  {
    input: 'example.com',
    allowedHosts: ['example.com'],
    expected: true,
    label: 'bare host without scheme is allowed',
  },
  {
    input: 'example.com:8080',
    allowedHosts: ['example.com'],
    expected: true,
    label: 'bare host with port is allowed',
  },
  {
    input: 'https://sub.example.com',
    allowedHosts: ['example.com'],
    expected: false,
    label: 'exact list does not cover subdomains',
  },
  {
    input: 'https://xn--example.com',
    allowedHosts: ['example.com'],
    expected: false,
    label: 'rejects punycode host not on list',
  },
  {
    input: 'not a url',
    allowedHosts: ['example.com'],
    expected: false,
    label: 'rejects malformed input without throwing',
  },
  {
    input: 'https://',
    allowedHosts: ['example.com'],
    expected: false,
    label: 'rejects malformed URL without throwing',
  },
];

describe.each(cases)(
  'hostAllowed',
  ({ input, allowedHosts, expected, label }) => {
    it(label, () => {
      expect(hostAllowed(input, allowedHosts)).toBe(expected);
    });
  },
);

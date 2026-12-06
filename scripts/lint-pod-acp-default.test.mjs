import { describe, it, expect } from 'vitest';
import { nonAcpDefaults, ACP_CONFIG } from './lint-pod-acp-default.mjs';

const WAC = '@css:config/file.json';

describe('lint-pod-acp-default', () => {
  it('finds a WAC default in every form a deploy file sets one', () => {
    expect(nonAcpDefaults(`CSS_CONFIG=${WAC}`)).toEqual([{ line: 1, value: WAC }]);
    expect(nonAcpDefaults(`ENV CSS_CONFIG=${WAC}`)).toEqual([{ line: 1, value: WAC }]);
    expect(nonAcpDefaults(`      CSS_CONFIG: "${WAC}"`)).toEqual([{ line: 1, value: WAC }]);
    expect(nonAcpDefaults(`      CSS_CONFIG: "\${CSS_CONFIG:-${WAC}}"`)).toEqual([{ line: 1, value: WAC }]);
  });
  it('passes the ACP config, an empty value, a plain read and a comment', () => {
    expect(nonAcpDefaults(`CSS_CONFIG=${ACP_CONFIG}`)).toEqual([]);
    expect(nonAcpDefaults(`      CSS_CONFIG: "\${CSS_CONFIG:-${ACP_CONFIG}}"`)).toEqual([]);
    expect(nonAcpDefaults('CSS_CONFIG=')).toEqual([]);
    expect(nonAcpDefaults('  -c "${CSS_CONFIG}" \\')).toEqual([]);
    expect(nonAcpDefaults(`# CSS_CONFIG=${WAC}`)).toEqual([]);
  });
  it('names the line', () => {
    expect(nonAcpDefaults(`a\nb\nCSS_CONFIG=${WAC}`)[0].line).toBe(3);
  });
});

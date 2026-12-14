
import {it,expect} from 'vitest';
import {inspectPythonTestDelta,pythonDependencyCandidates} from './agent-python-test-guard.ts';
const before='from core import solve\nfrom unittest.mock import patch\n';
const related=[{path:'core.py',content:'def solve(q): return q\ndef recognize(img): return img\n'}];
it('uses actual root Python dependency context even for tests under tests/',()=>{
 expect(pythonDependencyCandidates('tests/test_core.py',before)).toContain('core.py');
 expect(pythonDependencyCandidates('tests/test_core.py',before)).not.toContain('unittest.py');
});
it('rejects nonexistent mock targets and empty exception tests without executing source',async()=>{
 const after=before+'@patch("core.get_ocr_data")\ndef test_ocr(mock):\n    with self.assertRaises(ValueError):\n        pass\n';
 const r=await inspectPythonTestDelta('tests/test_core.py',before,after,related);
 expect(r.status).toBe('invalid');
 expect(r.issues).toContainEqual({code:'missing_mock_target',subject:'core.get_ocr_data'});
 expect(r.issues).toContainEqual({code:'empty_exception_test',subject:'test_ocr'});
});
it('accepts real dependency mocks and does not run source',async()=>{
 const after=before+'@patch("core.recognize")\ndef test_ocr(mock):\n    assert solve(1) == 1\nraise RuntimeError("must not execute")\n';
 expect(await inspectPythonTestDelta('tests/test_core.py',before,after,related)).toMatchObject({status:'valid'});
 expect((await inspectPythonTestDelta('tests/test_core.py',before,before+'def test_stub():\n    ...\n',related)).issues).toContainEqual({code:'empty_test',subject:'test_stub'});
 expect((await inspectPythonTestDelta('tests/test_core.py',before,before+'from core import nonexistent\n',related)).issues).toContainEqual({code:'missing_python_export',subject:'core.nonexistent'});
});
it('does not infer absent exports from a dynamic module or unverified source',async()=>{
 const after=before+'@patch("core.get_ocr_data")\ndef test_ocr(mock):\n    assert solve(1) == 1\n';
 expect((await inspectPythonTestDelta('tests/test_core.py',before,after,[])).status).toBe('valid');
 expect((await inspectPythonTestDelta('tests/test_core.py',before,after,[{path:'core.py',content:'def __getattr__(name): return None\n'}])).status).toBe('valid');
});

it('rejects the observed pattern of asserting only the patched method, and accepts syntax repairs',async()=>{
 const original='from unittest.mock import patch\n';
 const after=original+'@patch("core.TripleClick.feed")\ndef test_click(mock):\n    click = TripleClick()\n    self.assertTrue(click.feed(1))\n';
 expect((await inspectPythonTestDelta('tests/test_core.py',original,after,[])).issues).toContainEqual({code:'mock_only_test',subject:'test_click'});
 expect((await inspectPythonTestDelta('core.py','def broken(:','def fixed(): return 1\n',[])).status).toBe('valid');
});

it('preserves exact literal regression expectations in explicit test-only tasks',async()=>{
 const before='def test_box(self):\n    self.assertEqual(q.choices[1].box,(2,50,40,84))\n';
 const after=before.replace('(2,50,40,84)','(5,50,25,65)');
 expect((await inspectPythonTestDelta('tests/test_core.py',before,after,[],true)).issues).toContainEqual({code:'changed_literal_expectation',subject:'test_box'});
 expect((await inspectPythonTestDelta('tests/test_core.py',before,after,[],false)).status).toBe('valid');
 expect((await inspectPythonTestDelta('tests/test_core.py',before,before+'\ndef test_extra():\n    assert solve(1) == 1\n',[],true)).status).toBe('valid');
});

it('rejects deleted tests, removed original literal assertions and newly tautological tests (port of #1283)',async()=>{
 const before='def test_box(self):\n    self.assertEqual(q.box,(2,50,40,84))\ndef test_other():\n    assert solve(1) == 1\n';
 const after='def test_box(self):\n    assert solve(2) == 2\ndef test_new():\n    assert True\n';
 const result=await inspectPythonTestDelta('tests/test_core.py',before,after,[],true);
 expect(result.issues).toContainEqual({code:'removed_test',subject:'test_other'});
 expect(result.issues).toContainEqual({code:'removed_literal_assertion',subject:'test_box'});
 expect(result.issues).toContainEqual({code:'tautological_test',subject:'test_new'});
});

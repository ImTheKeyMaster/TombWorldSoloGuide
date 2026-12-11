"""Deathwatch Bombard frag cannon regression using the bundled roster and combat engine."""
from pathlib import Path
import subprocess
import unittest

ROOT = Path(__file__).resolve().parents[1]


class DeathwatchFragCannonTests(unittest.TestCase):
    def test_shell_rending_and_piercing_do_not_change_shrapnel(self):
        script = r"""
const assert = require('node:assert/strict');
const fs = require('node:fs');
const roster = JSON.parse(fs.readFileSync('Player_Operatives/DeathWatch.json', 'utf8'));
const bombard = roster.operatives.find(operative => operative.id === 'bombard');
const weapons = bombard.weapons.filter(weapon => weapon.type === 'ranged');
const app = fs.readFileSync('app.js', 'utf8');
const take = (first, last) => {
  const start = app.indexOf('  function ' + first + '(');
  const end = app.indexOf(last, start);
  assert(start >= 0 && end > start, first);
  return app.slice(start, end);
};
const api = new Function(
  'rollDice',
  'const isDeathwatchPlayerTeam = () => true;' +
  take('parseWeaponDamage', '  const combatAbilityHandlers') +
  take('classifyCombatDice', '  async function requestAttackDiceForProfile') +
  take('retainSuccessfulDice', '  function beneficialRerollChoice') +
  take('weaponHasRule', '  function automaticWeaponRuleMessages') +
  take('applySevereToAttackDice', '  function severeAppliedHtml') +
  'return {playerWeaponProfile, classifyCombatDice, applyAttackSuccessConversions, rolledAttackDiceForProfile, effectiveDefenseDiceCount};'
)(() => [6, 4, 3, 2]);
const profile = name => {
  const weaponIndex = weapons.findIndex(weapon => weapon.name === name);
  assert(weaponIndex >= 0);
  return api.playerWeaponProfile(weapons[weaponIndex], {
    operativeId: bombard.id, attackType: 'shoot', weaponIndex
  });
};
const shell = profile('Frag cannon (shell)');
const shrapnel = profile('Frag cannon (shrapnel)');
assert.deepEqual(shell.rules, ['Piercing 1', 'Rending']);
assert.deepEqual(shrapnel.rules, ['Torrent 2"']);
assert.deepEqual([shell.dice, shell.hit, shell.normal, shell.crit], [4, 3, 5, 7]);
assert.deepEqual([shrapnel.dice, shrapnel.hit, shrapnel.normal, shrapnel.crit], [5, 3, 4, 5]);

const resolve = (values, weapon) => api.applyAttackSuccessConversions(
  api.classifyCombatDice(values, weapon.hit, weapon.critThreshold), weapon
);
const shellMixed = resolve([6, 4, 3, 2], shell);
assert.deepEqual(shellMixed.map(die => die.kind), ['crit', 'crit', 'hit', 'miss']);
assert.deepEqual(api.rolledAttackDiceForProfile(shell), shellMixed);
assert.equal(shellMixed.filter(die => die.rendingConverted).length, 1);
assert.deepEqual(api.applyAttackSuccessConversions(shellMixed, shell), shellMixed,
  'Resuming a saved roll must not grant a second Rending conversion');
assert.equal(api.effectiveDefenseDiceCount(shell, shellMixed), 2);
const shellNoCrit = resolve([5, 4, 3, 2], shell);
assert.deepEqual(shellNoCrit.map(die => die.kind), ['hit', 'hit', 'hit', 'miss']);
assert.equal(api.effectiveDefenseDiceCount(shell, shellNoCrit), 2);
assert.equal(resolve([6, 6, 2, 1], shell).filter(die => die.rendingConverted).length, 0);
const shrapnelMixed = resolve([6, 4, 3, 2, 1], shrapnel);
assert.deepEqual(shrapnelMixed.map(die => die.kind), ['crit', 'hit', 'hit', 'miss', 'miss']);
assert.equal(api.effectiveDefenseDiceCount(shrapnel, shrapnelMixed), 3);
"""
        run = subprocess.run(
            ["node", "-e", script], cwd=ROOT, capture_output=True, text=True, timeout=30
        )
        self.assertEqual(run.returncode, 0, run.stderr or run.stdout)

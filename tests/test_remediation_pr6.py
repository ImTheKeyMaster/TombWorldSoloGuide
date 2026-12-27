#!/usr/bin/env python3
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class RemediationPr6Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = (ROOT / "app.js").read_text()

    def function_source(self, name, next_name):
        return self.app.split(f"function {name}(", 1)[1].split(f"function {next_name}(", 1)[0]

    def test_reinforcement_runs_only_from_strategy_pipeline_after_events(self):
        start = self.function_source("startTurningPoint", "completeStrategyStage")
        self.assertLess(start.index("processEventStage();"), start.index("processReinforcementStage();"))
        self.assertIn("if(!state.strategyData.eventPending)processReinforcementStage();", start)
        self.assertEqual(self.app.count("processReinforcementStage();"), 2)
        trigger = self.function_source("reinforcementTriggered", "confirmReinforcementPlacement")
        self.assertIn("state.strategyPipeline?.current==='reinforcement'", trigger)
        self.assertIn("state.turningPoint>1", trigger)
        self.assertIn("Number(data.grade)>0", trigger)

    def test_generation_reuses_canonical_table_and_preserves_variant_and_order(self):
        reinforcement = self.function_source("processReinforcementStage", "reinforcementTriggered")
        self.assertIn("randomReinforcement()", reinforcement)
        self.assertIn("weaponId:rr.weaponId", reinforcement)
        self.assertIn("deployed:false", reinforcement)
        self.assertIn("function randomReinforcement(){", self.app)
        self.assertIn("const result=rollNpo();", self.app)
        create = self.function_source("createNpo", "rollNpo")
        self.assertIn("weaponId,order:'Conceal'", create)

    def test_official_quantity_and_ten_npo_limit(self):
        source = self.function_source("processReinforcementStage", "reinforcementTriggered")
        self.assertLess(source.index("d.grade=threatGrade()"), source.index("requested=gradeConfig(d.grade).reinforcements"))
        self.assertIn("requested=gradeConfig(d.grade).reinforcements", source)
        self.assertIn("MAX_NPOS-activeNpos().length", source)
        self.assertIn("actual=Math.min(requested,slots)", source)
        self.assertIn("blocked=requested-actual", source)
        self.assertIn("The battlefield limit of ${MAX_NPOS} NPOs was reached.", self.app)
        self.assertIn("No eligible physical NPO models remain in the Tomb World inventory.", self.app)

    def test_placement_is_manual_and_blocks_progress_until_confirmed(self):
        card = self.function_source("strategyProgressHtml", "strategyEventHtml")
        self.assertIn("Roll a D6 to select one of the six hatchways, open or closed", card)
        self.assertIn("within control range of its access point or as close as possible", card)
        self.assertIn("state.reinforcementState.status!=='placement'", card)
        placement = self.function_source("confirmReinforcementPlacement", "rollInitiative")
        self.assertIn("Boolean(confirmed)", placement)
        self.assertIn("npo.deployed=npo.reinforcement.placementConfirmed", placement)
        self.assertIn("placementConfirmed", placement)
        self.assertNotIn("coordinates", placement)
        self.assertNotIn("data-reinforcement-hatchway", card)
        self.assertNotIn("recordReinforcementHatchway", self.app)

    def test_reinforcement_state_and_metadata_are_normalized(self):
        initial = self.app.split("const initialState = () => ({", 1)[1].split("\n  });", 1)[0]
        self.assertIn("reinforcementState:{turningPoint:0,status:'idle',operativeIds:[],blockedOperativeIds:[],blocked:0,blockedByCapacity:0,blockedByInventory:0}", initial)
        normalize = self.function_source("normalizeState", "npoDefinition")
        self.assertIn("isRecord(raw.reinforcementState)", normalize)
        self.assertIn("normalizeIdList(importedReinforcements.operativeIds", normalize)
        npo = self.function_source("normalizeNpo", "mission")
        self.assertIn("placementConfirmed:Boolean", npo)


if __name__ == "__main__":
    unittest.main()

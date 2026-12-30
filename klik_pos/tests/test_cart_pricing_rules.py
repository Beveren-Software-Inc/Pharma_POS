"""Cart pricing rules and the missing POS Profile fallback."""

from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase

from klik_pos.api import item
from klik_pos.klik_pos.utils import NoPOSProfileError

PROFILE = frappe._dict(company="Test Co", warehouse="Main", selling_price_list="Standard Selling")


class TestCartPricingRules(FrappeTestCase):
	def price(self, cart, results, profile=PROFILE):
		def cached(doctype, name, fields=None, **kwargs):
			if doctype == "Item" and kwargs.get("as_dict"):
				return frappe._dict(item_group="Drugs", brand=None)
			return "Nos"

		with (
			patch.object(item, "get_current_pos_profile", return_value=profile),
			patch.object(item.frappe, "get_cached_value", side_effect=cached),
			patch.object(item, "apply_pricing_rule", return_value=results) as engine,
		):
			return item.apply_pricing_rules_to_cart(cart), engine

	def test_sends_transaction_doctype(self):
		_, engine = self.price([{"id": "A", "price": 10, "quantity": 1}], [{}])
		self.assertEqual(engine.call_args.args[0].doctype, "Sales Invoice")

	def test_lines_without_rule_keep_their_own_price(self):
		cart = [
			{"id": "A", "cartLineId": "1", "price": 10, "quantity": 1},
			{"id": "A", "cartLineId": "2", "price": 25, "quantity": 1},
		]
		result, _ = self.price(cart, [{}, {}])
		self.assertEqual(result, cart)

	def test_discount_is_not_compounded_and_is_undone(self):
		rule = {"pricing_rules": '["R1"]', "has_pricing_rule": 1, "discount_percentage": 10}
		once, _ = self.price([{"id": "A", "price": 100, "quantity": 2}], [rule])
		twice, _ = self.price(once, [rule])
		self.assertEqual(twice[0]["price"], 90)
		self.assertEqual(twice[0]["original_price"], 100)

		cleared, _ = self.price(twice, [{}])
		self.assertEqual(cleared[0]["price"], 100)
		self.assertFalse(cleared[0]["has_pricing_rule"])

	def test_rate_and_amount_rules(self):
		base = {"pricing_rules": '["R1"]', "has_pricing_rule": 1}
		cart = [{"id": "A", "price": 100, "quantity": 1}]
		result, _ = self.price(cart, [{**base, "price_list_rate": 40}])
		self.assertEqual(result[0]["price"], 40)
		result, _ = self.price(cart, [{**base, "discount_amount": 15}])
		self.assertEqual(result[0]["price"], 85)

	def test_engine_failure_keeps_cart(self):
		cart = [{"id": "A", "price": 90, "original_price": 100, "has_pricing_rule": 1}]
		result, _ = self.price(cart, [])
		self.assertEqual(result, cart)

	def test_profile_ignoring_rules(self):
		profile = frappe._dict(PROFILE, ignore_pricing_rule=1)
		cart = [{"id": "A", "price": 90, "original_price": 100, "has_pricing_rule": 1}]
		result, engine = self.price(cart, [], profile)
		engine.assert_not_called()
		self.assertEqual(result[0]["price"], 100)


class TestMissingPOSProfile(FrappeTestCase):
	def test_missing_profile_is_not_logged(self):
		with (
			patch.object(item, "get_current_pos_profile", side_effect=NoPOSProfileError("none")),
			patch.object(item.frappe, "log_error") as log,
		):
			pos_doc, *_ = item._get_pos_context()
			cart = [{"id": "A", "price": 10}]
			self.assertEqual(item.apply_pricing_rules_to_cart(cart), cart)
		self.assertFalse(pos_doc)
		log.assert_not_called()

	def test_unexpected_failure_is_logged(self):
		with (
			patch.object(item, "get_current_pos_profile", side_effect=RuntimeError("boom")),
			patch.object(item.frappe, "log_error") as log,
		):
			item._get_pos_context()
		log.assert_called_once()

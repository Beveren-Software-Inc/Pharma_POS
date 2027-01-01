from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase

from klik_pos.api import batch_and_lot

LOTS = "beveren_health.beveren_health.customize.dispensing_lot"


class TestBatchAndLot(FrappeTestCase):
	"""The cart lines the POS sends are checked before the sale is created."""

	def setUp(self):
		if "beveren_health" not in frappe.get_installed_apps():
			self.skipTest("beveren_health is not installed")

	def rows_sent(self, items):
		with (
			patch(f"{LOTS}.is_sale_batch_and_lot_required", return_value=True),
			patch(f"{LOTS}.get_missing_batch_or_lot", return_value=[]) as check,
		):
			batch_and_lot.get_missing_messages(items, "Delivery Note")
		return check.call_args.args[0]

	def test_cart_line_is_read_for_the_check(self):
		rows = self.rows_sent(
			[
				{"id": "ITEM-A", "name": "Medicine A", "batchNumber": "B1"},
				{"item_code": "ITEM-B", "item_name": "Medicine B", "custom_batch": "B2"},
				{"name": "No item code"},
			]
		)
		self.assertEqual(
			[(row["item_code"], row["item_name"], row["batch_no"]) for row in rows],
			[("ITEM-A", "Medicine A", "B1"), ("ITEM-B", "Medicine B", "B2")],
		)
		self.assertFalse(any(row["lots"] for row in rows))

	def test_missing_lot_stops_the_sale(self):
		message = "Medicine A: the dispensing lot is missing."
		with patch.object(batch_and_lot, "get_missing_messages", return_value=[message]):
			self.assertRaisesRegex(
				frappe.ValidationError, message, batch_and_lot.validate_batch_and_lot, [], "Delivery Note"
			)

	def test_nothing_is_checked_while_the_switch_is_off(self):
		with (
			patch(f"{LOTS}.is_sale_batch_and_lot_required", return_value=False),
			patch(f"{LOTS}.get_missing_batch_or_lot") as check,
		):
			batch_and_lot.validate_batch_and_lot([{"id": "ITEM-A"}], "Delivery Note")
		check.assert_not_called()

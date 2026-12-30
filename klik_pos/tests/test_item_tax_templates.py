"""Item Tax Template list behind the POS cart dropdown."""

from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase

from klik_pos.api.tax import get_item_tax_templates


class TestItemTaxTemplatesList(FrappeTestCase):
	@patch("klik_pos.api.tax.frappe")
	def test_only_templates_marked_use_in_pos_are_listed(self, mock_frappe):
		mock_frappe.db.has_column.return_value = True
		mock_frappe.get_all.return_value = [frappe._dict(name="VAT 10% - Item", title="VAT 10%")]

		result = get_item_tax_templates("Test Company")

		self.assertEqual(
			mock_frappe.get_all.call_args.kwargs["filters"],
			{"company": "Test Company", "disabled": 0, "custom_use_in_pos": 1},
		)
		self.assertEqual(result["data"], [{"id": "VAT 10% - Item", "name": "VAT 10%"}])

	@patch("klik_pos.api.tax.frappe")
	def test_before_migration_all_enabled_templates_are_listed(self, mock_frappe):
		mock_frappe.db.has_column.return_value = False
		mock_frappe.get_all.return_value = [frappe._dict(name="Zero Rated", title="Zero Rated")]

		result = get_item_tax_templates("Test Company")

		self.assertTrue(result["success"])
		self.assertEqual(
			mock_frappe.get_all.call_args.kwargs["filters"],
			{"company": "Test Company", "disabled": 0},
		)

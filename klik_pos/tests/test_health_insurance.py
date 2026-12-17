"""Health Insurance list behind the POS insurance dropdown.

``Health Insurance`` lives in the optional Healthcare app, so the POS lookup must
return only the plans enabled for pharmacy (``allow_pharmacy``) while remaining
safe when Healthcare - or that column on an older Healthcare version - is absent.
"""

from unittest.mock import patch

from frappe.tests.utils import FrappeTestCase

from klik_pos.api.health_insurance import get_health_insurance_list


class TestHealthInsuranceList(FrappeTestCase):
	@patch("klik_pos.api.health_insurance.frappe")
	def test_only_pharmacy_enabled_plans_are_returned(self, mock_frappe):
		mock_frappe.db.exists.return_value = True
		mock_frappe.db.has_column.return_value = True
		mock_frappe.get_all.return_value = [
			{
				"name": "Pharmacy Plan",
				"insurance_company": "Pharmacy Plan",
				"insurance_coverage_": 80,
				"mode_of_payment": "Insurance",
				"allow_pharmacy": 1,
			}
		]

		result = get_health_insurance_list()

		self.assertTrue(result["success"])
		call_kwargs = mock_frappe.get_all.call_args.kwargs
		self.assertEqual(call_kwargs["filters"]["allow_pharmacy"], 1)
		self.assertIn("allow_pharmacy", call_kwargs["fields"])
		self.assertEqual(result["data"][0]["allow_pharmacy"], 1)

	@patch("klik_pos.api.health_insurance.frappe")
	def test_older_healthcare_without_allow_pharmacy_column_still_lists_plans(self, mock_frappe):
		"""Healthcare installed but the allow_pharmacy column is not there yet."""
		mock_frappe.db.exists.return_value = True
		mock_frappe.db.has_column.side_effect = lambda doctype, column: column != "allow_pharmacy"
		mock_frappe.get_all.return_value = [
			{
				"name": "Plan",
				"insurance_company": "Plan",
				"insurance_coverage_": 50,
				"mode_of_payment": "Cash",
			}
		]

		result = get_health_insurance_list()

		self.assertTrue(result["success"])
		self.assertNotIn("allow_pharmacy", mock_frappe.get_all.call_args.kwargs["filters"])
		self.assertEqual(len(result["data"]), 1)

	@patch("klik_pos.api.health_insurance.frappe")
	def test_healthcare_not_installed_returns_message(self, mock_frappe):
		mock_frappe.db.exists.return_value = False

		result = get_health_insurance_list()

		self.assertFalse(result["success"])
		self.assertIn("Healthcare", result["message"])
		mock_frappe.get_all.assert_not_called()
		mock_frappe.db.has_column.assert_not_called()

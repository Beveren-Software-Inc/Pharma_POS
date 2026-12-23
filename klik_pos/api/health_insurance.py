# Copyright (c) 2026, Pharma POS and contributors
# For license information, please see license.txt

"""
Health Insurance (Healthcare module) integration for POS.
Fetches Health Insurance list and details for insurance payment flow.
"""

import frappe
from frappe import _
from frappe.utils import cint, flt

from klik_pos.klik_pos.utils import pos_api


@pos_api
def get_health_insurance_list():
	"""
	Return list of Health Insurance docs with name, insurance_company,
	insurance_coverage_ (%), and mode_of_payment for POS insurance split.

	Only plans with ``allow_pharmacy`` ticked are returned; the flag lives on
	the Health Insurance DocType in the optional Healthcare app and marks the
	plans a pharmacy sale may use. Every Healthcare dependency is guarded so a
	site without the app (or with an older Healthcare that has no
	``allow_pharmacy`` column) keeps working:

	* Health Insurance DocType missing -> ``success: False`` with a message
	* ``allow_pharmacy`` column missing -> no filter, every plan is returned
	* ``insurance_coverage_`` / ``mode_of_payment`` missing -> defaults filled in
	"""
	try:
		if not frappe.db.exists("DocType", "Health Insurance"):
			return {
				"success": False,
				"message": "Health Insurance DocType not found. Install Healthcare app.",
			}
		has_coverage = frappe.db.has_column("Health Insurance", "insurance_coverage_")
		has_mop = frappe.db.has_column("Health Insurance", "mode_of_payment")
		has_allow_pharmacy = frappe.db.has_column("Health Insurance", "allow_pharmacy")
		fields = ["name", "insurance_company"]
		if has_coverage:
			fields.append("insurance_coverage_")
		if has_mop:
			fields.append("mode_of_payment")
		if has_allow_pharmacy:
			fields.append("allow_pharmacy")
		filters = {"name": ["!=", ""]}
		if has_allow_pharmacy:
			filters["allow_pharmacy"] = 1
		rows = frappe.get_all(
			"Health Insurance",
			fields=fields,
			filters=filters,
			order_by="insurance_company asc",
		)
		for r in rows:
			if has_coverage:
				r["insurance_coverage_"] = flt(r.get("insurance_coverage_") or 0)
			else:
				r["insurance_coverage_"] = 0
			if not has_mop:
				r["mode_of_payment"] = None
			if has_allow_pharmacy:
				r["allow_pharmacy"] = cint(r.get("allow_pharmacy"))
		return {"success": True, "data": rows}
	except Exception as e:
		frappe.log_error(frappe.get_traceback(), "Health Insurance List Error")
		return {"success": False, "message": str(e)}

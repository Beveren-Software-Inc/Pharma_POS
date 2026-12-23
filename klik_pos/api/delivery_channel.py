# Copyright (c) 2026, Beveren Sooftware Inc and contributors
# For license information, please see license.txt

import frappe

from klik_pos.klik_pos.utils import pos_api


@pos_api
def get_delivery_channel_list():
	"""Get list of all Delivery Channels."""
	try:
		if not frappe.db.exists("DocType", "Delivery Channel"):
			frappe.throw("Delivery Channel doctype not found.")

		channels = frappe.get_all(
			"Delivery Channel",
			# Include mode_of_payment so frontend can create POS payment rows
			# even when company deliveries are paid later (amount 0.0).
			fields=["name", "delivery_via", "mode_of_payment"],
			order_by="delivery_via asc",
		)
		return {"success": True, "data": channels}
	except Exception as e:
		frappe.log_error(frappe.get_traceback(), "Error fetching delivery channels")
		return {"success": False, "error": str(e)}

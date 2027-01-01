import frappe
from frappe import _
from frappe.utils import cint

from klik_pos.klik_pos.utils import NoPOSProfileError, get_current_pos_profile, pos_api


def is_batch_and_lot_required(doctype):
	"""Whether Dispensing Setting blocks a sale without a batch or dispensing lot."""
	try:
		from beveren_health.beveren_health.customize.dispensing_lot import is_sale_batch_and_lot_required
	except ImportError:
		# No beveren_health, or an older one that does not check sales.
		return False
	return is_sale_batch_and_lot_required(doctype)


def get_missing_messages(items, doctype):
	"""Cart lines without a batch or dispensing lot, when Dispensing Setting requires them."""
	if not is_batch_and_lot_required(doctype):
		return []

	from beveren_health.beveren_health.customize.dispensing_lot import get_missing_batch_or_lot

	from klik_pos.api.sales_invoice import _collect_dispensing_lot_names_for_pos_item

	rows = []
	for item in items or []:
		# The dispensed item is the one that leaves the stock, also for an alternative drug.
		item_code = item.get("id") or item.get("item_code")
		if not item_code:
			continue
		lots = {**item, "dispensingLots": item.get("custom_dispensing_lot")}
		rows.append(
			{
				"item_code": item_code,
				"item_name": item.get("name") or item.get("item_name"),
				"batch_no": item.get("batchNumber") or item.get("batch_no") or item.get("custom_batch"),
				"lots": _collect_dispensing_lot_names_for_pos_item(lots),
			}
		)
	return get_missing_batch_or_lot(rows, doctype)


def validate_batch_and_lot(items, doctype):
	"""Stop a sale before its Sales Order or invoice is created."""
	messages = get_missing_messages(items, doctype)
	if messages:
		frappe.throw("<br>".join(messages), title=_("Batch or dispensing lot missing"))


@pos_api
def get_missing_batch_or_lot(items: str | list):
	"""Messages for the POS to show before payment or dispensing. Empty when nothing is missing."""
	try:
		profile = get_current_pos_profile()
	except NoPOSProfileError:
		frappe.clear_last_message()
		return []
	hospital = cint(getattr(profile, "custom_is_hospital_pharmacy", 0))
	return get_missing_messages(frappe.parse_json(items), "Delivery Note" if hospital else "Sales Invoice")

# Copyright (c) 2026, Beveren Sooftware Inc and contributors
# For license information, please see license.txt

import json

import frappe
from frappe import _
from frappe.utils import flt, nowdate, strip_html_tags

from klik_pos.klik_pos.utils import pos_api


def _to_bool(value):
	return value in (1, "1", True, "true", "True")


@pos_api
def search_employees(search_query: str = "", limit: int = 20):
	"""Search employees for internal medicine dispensing."""
	try:
		if not frappe.db.exists("DocType", "Employee"):
			return []

		try:
			limit = max(1, min(int(limit), 50))
		except Exception:
			limit = 20

		filters = {"status": "Active"}
		or_filters = None
		if search_query and search_query.strip():
			q = f"%{search_query.strip()}%"
			or_filters = [
				["employee_name", "like", q],
				["name", "like", q],
			]

		fields = ["name", "employee_name", "company", "department", "designation"]
		meta = frappe.get_meta("Employee")
		available = {f.fieldname for f in meta.fields}
		fields = [f for f in fields if f == "name" or f in available]

		return frappe.get_all(
			"Employee",
			fields=fields,
			filters=filters,
			or_filters=or_filters,
			order_by="employee_name asc",
			limit=limit,
		)
	except Exception as e:
		frappe.log_error(frappe.get_traceback(), "Error searching employees")
		frappe.throw(f"Failed to search employees: {e!s}")


def _link_employee_to_customer(customer, employee_id, employee_name=None):
	"""Attach/sync the Employee link fields on a Customer (idempotent).

	``Customer.name`` equals the Employee ID by convention, but the explicit link
	(``custom_employee`` / ``custom_employee_name``) may be empty on customers that
	were created before those fields existed. Backfilling here makes the relation
	queryable directly on the Customer, no matter when the customer was created.
	"""
	customer = (customer or "").strip()
	employee_id = (employee_id or "").strip()
	if not customer or not employee_id:
		return customer

	has_employee = frappe.db.has_column("Customer", "custom_employee")
	has_employee_name = frappe.db.has_column("Customer", "custom_employee_name")
	if not has_employee and not has_employee_name:
		return customer

	if not frappe.db.exists("Customer", customer):
		return customer

	display_name = (employee_name or "").strip() or (
		frappe.db.get_value("Employee", employee_id, "employee_name") or ""
	).strip()

	updates = {}
	if has_employee:
		current_employee = (frappe.db.get_value("Customer", customer, "custom_employee") or "").strip()
		if current_employee != employee_id:
			updates["custom_employee"] = employee_id
	if has_employee_name and display_name:
		current_employee_name = (
			frappe.db.get_value("Customer", customer, "custom_employee_name") or ""
		).strip()
		if current_employee_name != display_name:
			updates["custom_employee_name"] = display_name

	if updates:
		try:
			frappe.db.set_value("Customer", customer, updates, update_modified=False)
		except Exception:
			frappe.log_error(
				frappe.get_traceback(),
				f"Could not link employee {employee_id} to customer {customer}",
			)

	return customer


def _create_or_get_employee_customer(employee_id, display_name=None):
	"""Get or create the Customer that represents an employee (name = Employee ID)."""
	employee_id = (employee_id or "").strip()
	if not employee_id:
		frappe.throw(_("Employee is required"))

	display_name = (display_name or "").strip()
	if not display_name:
		employee = frappe.get_cached_doc("Employee", employee_id)
		display_name = (employee.employee_name or employee_id).strip()

	if frappe.db.exists("Customer", employee_id):
		current_name = frappe.db.get_value("Customer", employee_id, "customer_name")
		if current_name != display_name:
			frappe.db.set_value("Customer", employee_id, "customer_name", display_name, update_modified=False)
		return employee_id

	legacy_name = frappe.db.get_value("Customer", {"customer_name": display_name}, "name")
	if legacy_name and legacy_name != employee_id:
		try:
			frappe.rename_doc(
				"Customer",
				legacy_name,
				employee_id,
				force=True,
				merge=False,
				show_alert=False,
			)
		except Exception:
			frappe.log_error(
				frappe.get_traceback(),
				f"Could not rename customer {legacy_name} to employee id {employee_id}",
			)
			return legacy_name
		return employee_id

	customer = frappe.new_doc("Customer")
	customer.customer_name = display_name
	customer.customer_type = "Individual"
	customer.customer_group = frappe.db.get_single_value("Selling Settings", "customer_group") or "Individual"
	customer.territory = frappe.db.get_single_value("Selling Settings", "territory") or "All Territories"
	# Name equals the Employee ID. A later rename shows "Document renamed" in POS.
	customer.insert(ignore_permissions=True, set_name=employee_id)
	return customer.name


def _get_or_create_employee_customer(employee_id):
	"""Resolve the Customer for internal dispensing and always attach the Employee.

	Delegates customer creation to healthcare when available (shared behaviour with
	reception), then backfills ``custom_employee`` / ``custom_employee_name`` so the
	employee is linked even for customers created by earlier transactions.
	"""
	employee_id = (employee_id or "").strip()
	if not employee_id:
		frappe.throw(_("Employee is required"))
	if not frappe.db.exists("Employee", employee_id):
		frappe.throw(_("Employee {0} not found").format(employee_id))

	employee = frappe.get_cached_doc("Employee", employee_id)
	display_name = (employee.employee_name or employee_id).strip()

	customer = None
	try:
		from healthcare.api.billing import (
			_get_or_create_employee_customer as healthcare_get_customer,
		)

		customer = healthcare_get_customer(employee_id)
	except ImportError:
		customer = None

	if not customer:
		customer = _create_or_get_employee_customer(employee_id, display_name)

	return _link_employee_to_customer(customer, employee_id, display_name)


def _apply_internal_employee_invoice_flags(invoice, employee_id):
	if frappe.db.has_column("Sales Invoice", "custom_internal_employee"):
		invoice.custom_internal_employee = 1
	if frappe.db.has_column("Sales Invoice", "custom_internal_employee_dispensing"):
		invoice.custom_internal_employee_dispensing = 1
	if employee_id and frappe.db.has_column("Sales Invoice", "custom_employee"):
		invoice.custom_employee = employee_id


def _create_unpaid_internal_employee_invoice_from_so(sales_order, employee_id, cost_center=None):
	"""Draft unpaid Sales Invoice from a submitted internal-employee dispensing Sales Order."""
	so = sales_order if hasattr(sales_order, "items") else frappe.get_doc("Sales Order", sales_order)

	try:
		from healthcare.api.sales_order_cost_center import (
			apply_cost_center_to_sales_invoice,
			cost_center_from_sales_order,
			sales_invoice_item_from_sales_order_item,
		)
	except ImportError:
		apply_cost_center_to_sales_invoice = None
		cost_center_from_sales_order = None
		sales_invoice_item_from_sales_order_item = None

	invoice = frappe.new_doc("Sales Invoice")
	invoice.customer = so.customer
	if so.company:
		invoice.company = so.company
	invoice.posting_date = nowdate()
	invoice.due_date = invoice.posting_date
	if hasattr(invoice, "update_stock"):
		invoice.update_stock = 0

	if getattr(so, "patient", None) and frappe.db.exists("Patient", so.patient):
		if frappe.get_meta("Sales Invoice").has_field("patient"):
			invoice.patient = so.patient

	_apply_internal_employee_invoice_flags(invoice, employee_id)

	so_cc = None
	if cost_center_from_sales_order:
		so_cc = cost_center_from_sales_order(so)
	so_cc = so_cc or cost_center
	if so_cc and apply_cost_center_to_sales_invoice:
		apply_cost_center_to_sales_invoice(invoice, so_cc)
	elif so_cc and hasattr(invoice, "cost_center"):
		invoice.cost_center = so_cc
		if hasattr(invoice, "custom_created_at"):
			invoice.custom_created_at = so_cc

	items_added = 0
	for item in so.items:
		if sales_invoice_item_from_sales_order_item:
			invoice.append("items", sales_invoice_item_from_sales_order_item(so, item))
		else:
			invoice.append(
				"items",
				{
					"item_code": item.item_code,
					"item_name": item.item_name or item.item_code,
					"qty": item.qty,
					"rate": item.rate,
					"uom": item.uom,
					"sales_order": so.name,
					"cost_center": getattr(item, "cost_center", None) or so_cc,
				},
			)
		items_added += 1

	if not items_added:
		frappe.throw(_("No items found on Sales Order {0}").format(so.name))

	invoice.insert(ignore_permissions=True)
	return invoice.name


@pos_api
def create_employee_dispense_invoice(
	data=None, employee=None, items=None, company=None, cost_center=None, patient=None
):
	"""
	Dispense medicine to an employee from POS:
	- Get/create Customer (ID = Employee ID, name = employee display name)
	- Create submitted Sales Order (custom_is_pos + custom_internal_employee_dispensing)
	- Create submitted Delivery Note to consume stock
	- Optionally create draft unpaid Sales Invoice when POS Profile flag is set
	"""
	if isinstance(data, str):
		data = json.loads(data)
	if data is None and frappe.form_dict.get("data"):
		data = frappe.form_dict.get("data")
		if isinstance(data, str):
			data = json.loads(data)
	if isinstance(data, dict):
		employee = employee or data.get("employee")
		items = items or data.get("items")
		company = company or data.get("company")
		cost_center = cost_center or data.get("cost_center")
		patient = patient or data.get("patient")

	employee = employee or frappe.form_dict.get("employee")
	items = items or frappe.form_dict.get("items")
	company = company or frappe.form_dict.get("company")
	cost_center = cost_center or frappe.form_dict.get("cost_center")
	patient = patient or frappe.form_dict.get("patient")

	if isinstance(items, str):
		items = json.loads(items)

	employee = (employee or "").strip()
	if not employee:
		frappe.throw(_("Employee is required"))
	if not items:
		frappe.throw(_("Please add at least one item"))
	if not frappe.db.exists("Employee", employee):
		frappe.throw(_("Employee {0} not found").format(employee))

	from klik_pos.api.batch_and_lot import is_batch_and_lot_required, validate_batch_and_lot
	from klik_pos.api.sales_order import (
		_create_and_submit_delivery_note_from_sales_order,
		_get_active_pos_profile,
	)

	validate_batch_and_lot(items, "Delivery Note")
	batch_and_lot_required = is_batch_and_lot_required("Delivery Note")

	pos_profile = _get_active_pos_profile()
	company = (
		company or getattr(pos_profile, "company", None) or frappe.defaults.get_defaults().get("company")
	)
	if not company:
		frappe.throw(_("Company is required"))

	cost_center = cost_center or getattr(pos_profile, "cost_center", None)
	if not cost_center:
		cost_center = frappe.db.get_value("Company", company, "cost_center")
	if not cost_center:
		frappe.throw(_("Cost center is required"))

	create_invoice_now = _to_bool(getattr(pos_profile, "custom_create_invoice_on_internal_dispensing", 0))

	savepoint = "employee_dispense_so_dn"
	frappe.db.savepoint(savepoint)
	try:
		customer = _get_or_create_employee_customer(employee)

		doc = frappe.new_doc("Sales Order")
		doc.customer = customer
		doc.transaction_date = nowdate()
		doc.delivery_date = nowdate()
		doc.company = company

		if hasattr(doc, "set_warehouse") and getattr(pos_profile, "warehouse", None):
			doc.set_warehouse = pos_profile.warehouse
		if hasattr(doc, "reserve_stock"):
			doc.reserve_stock = 0

		if (
			patient
			and frappe.db.exists("Patient", patient)
			and frappe.get_meta("Sales Order").has_field("patient")
		):
			doc.patient = patient

		if frappe.db.has_column("Sales Order", "custom_is_pos"):
			doc.custom_is_pos = 1
		if frappe.db.has_column("Sales Order", "custom_internal_employee_dispensing"):
			doc.custom_internal_employee_dispensing = 1

		try:
			from healthcare.api.sales_order_cost_center import apply_cost_center_to_sales_order

			apply_cost_center_to_sales_order(doc, cost_center)
		except ImportError:
			doc.cost_center = cost_center

		for row in items:
			if not isinstance(row, dict) or not row.get("item_code"):
				continue
			qty = flt(row.get("qty") or row.get("quantity") or 0)
			if qty <= 0:
				continue
			line = {
				"item_code": row.get("item_code"),
				"qty": qty,
				"rate": flt(row.get("rate") or row.get("price") or 0),
				"delivery_date": nowdate(),
			}
			if row.get("item_name"):
				line["item_name"] = row.get("item_name")
			if row.get("uom"):
				line["uom"] = row.get("uom")
			batch_no = row.get("batch_no") or row.get("batchNumber")
			if batch_no and frappe.db.has_column("Sales Order Item", "batch_no"):
				line["batch_no"] = batch_no
			if batch_and_lot_required:
				# The Delivery Note made from this order needs what the cashier selected.
				lot = row.get("dispensingLot") or row.get("dispensing_lot") or row.get("custom_dispensing_lot")
				for field, value in (("custom_batch", batch_no), ("custom_dispensing_lot", lot)):
					if value and frappe.db.has_column("Sales Order Item", field):
						line[field] = value
			serial_no = row.get("serial_no") or row.get("serialNumber")
			if serial_no and frappe.db.has_column("Sales Order Item", "serial_no"):
				line["serial_no"] = serial_no
			if cost_center and frappe.get_meta("Sales Order Item").has_field("cost_center"):
				line["cost_center"] = cost_center
			doc.append("items", line)

		if not doc.items:
			frappe.throw(_("Please add at least one valid item"))

		doc.insert(ignore_permissions=True)
		doc.submit()
		delivery_note_name = _create_and_submit_delivery_note_from_sales_order(
			doc.name, pos_profile, cost_center=cost_center
		)

		invoice_name = None
		if create_invoice_now:
			invoice_name = _create_unpaid_internal_employee_invoice_from_so(
				doc, employee, cost_center=cost_center
			)

	except Exception as exc:
		frappe.db.rollback(save_point=savepoint)
		# Drop earlier notices (such as a customer rename alert) so the POS
		# shows this failure instead of the first server message.
		frappe.local.message_log = []
		frappe.log_error(frappe.get_traceback(), "Employee dispense failed")
		if isinstance(exc, frappe.PermissionError):
			message = _("You do not have permission to complete this dispense")
		else:
			message = strip_html_tags(str(exc)) or str(exc) or _("Unknown error")
		frappe.throw(_("Employee dispense failed: {0}").format(message))

	return {
		"name": invoice_name or doc.name,
		"sales_order_name": doc.name,
		"delivery_note_name": delivery_note_name,
		"sales_invoice_name": invoice_name,
		"customer": customer,
		"grand_total": doc.grand_total,
		"invoice_created": bool(invoice_name),
	}

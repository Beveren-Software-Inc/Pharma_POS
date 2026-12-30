from functools import wraps

import frappe
from frappe import _

# Performance optimization: Cache frequently accessed data per user and opening entry
# Key: f"{user}|{opening_entry or 'none'}", Value: POS Profile name (identity only)
_cached_pos_profiles = {}
_cached_company_data = {}

# Roles that are always allowed to use the POS write endpoints.
_POS_ACCESS_ROLES = frozenset(
	{
		"System Manager",
		"Administrator",
		"Pharmacist",
		"Pharmacy",
		"Healthcare Administrator",
		"Sales User",
		"Sales Manager",
		"Accounts User",
		"Accounts Manager",
	}
)


def require_pos_access():
	"""Guard sensitive POS write endpoints against non-POS authenticated users.

	Most POS APIs run with ``ignore_permissions``; this restores a coarse access check so that
	an authenticated but non-POS account (e.g. a leaked low-privilege login) cannot bill or
	dispense. Access is granted to POS/pharmacy/sales roles, or to any member of a POS Profile.
	Raises ``frappe.PermissionError`` otherwise.
	"""
	user = frappe.session.user
	if user == "Administrator":
		return
	if _POS_ACCESS_ROLES & set(frappe.get_roles(user)):
		return
	if frappe.db.exists("POS Profile User", {"user": user}):
		return
	frappe.throw(_("You are not permitted to use the Point of Sale."), frappe.PermissionError)


def pos_api(fn):
	"""Whitelist a POS method for logged-in POS users only.

	Guest access is denied, then ``require_pos_access`` checks that the caller
	has a POS/pharmacy/sales role or belongs to a POS Profile. The check runs
	outside the method body so a broad ``except Exception`` cannot swallow it.
	"""

	@wraps(fn)
	def wrapper(*args, **kwargs):
		require_pos_access()
		return fn(*args, **kwargs)

	return frappe.whitelist(allow_guest=False)(wrapper)


class NoPOSProfileError(frappe.ValidationError):
	"""The user has no open POS shift and is not assigned to a POS Profile."""


def get_current_pos_profile():
	"""Get the active POS Profile with identity-only caching keyed by user and opening entry.

	Returns a fresh POS Profile Doc each call to avoid stale field values.
	"""
	user = frappe.session.user

	from klik_pos.api.sales_invoice import get_current_pos_opening_entry

	current_opening_entry = get_current_pos_opening_entry()
	cache_key = f"{user}|{current_opening_entry or 'none'}"

	# Resolve POS Profile name using cache identity
	if cache_key in _cached_pos_profiles:
		pos_profile_name = _cached_pos_profiles[cache_key]
	else:
		if current_opening_entry:
			opening_doc = frappe.get_doc("POS Opening Entry", current_opening_entry)
			pos_profile_name = opening_doc.pos_profile
		else:
			pos_profile_name = frappe.get_value("POS Profile User", {"user": user}, "parent")
			if not pos_profile_name:
				frappe.throw(_("No POS Profile found for user {0}").format(user), NoPOSProfileError)

		# Cache identity (name) only
		_cached_pos_profiles[cache_key] = pos_profile_name

	# Mania: Always fetch a fresh doc to ensure latest fields -> Issue reported 04/11/2025
	pos_profile_doc = frappe.get_doc("POS Profile", pos_profile_name)
	return pos_profile_doc


def clear_pos_profile_cache(user=None):
	"""Clear cached POS Profile identities. If user provided, clear all entries for that user."""
	global _cached_pos_profiles

	if user:
		# Clear all cache entries matching the user prefix
		keys_to_delete = [k for k in list(_cached_pos_profiles.keys()) if k.startswith(f"{user}|")]
		for k in keys_to_delete:
			del _cached_pos_profiles[k]
		if keys_to_delete:
			frappe.logger().info(
				f"🧹 POS Profile cache cleared for user: {user} ({len(keys_to_delete)} entries)"
			)
	else:
		# Clear cache for current user
		current_user = frappe.session.user
		keys_to_delete = [k for k in list(_cached_pos_profiles.keys()) if k.startswith(f"{current_user}|")]
		for k in keys_to_delete:
			del _cached_pos_profiles[k]
		if keys_to_delete:
			frappe.logger().info(
				f"🧹 POS Profile cache cleared for user: {current_user} ({len(keys_to_delete)} entries)"
			)


def get_user_default_company():
	user = frappe.session.user
	return frappe.defaults.get_user_default(user, "Company")

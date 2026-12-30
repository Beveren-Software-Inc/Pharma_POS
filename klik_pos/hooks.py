app_name = "klik_pos"
app_title = "Pharma POS"
app_publisher = "Beveren Sooftware Inc"
app_description = "Pharma POS: A pharmacy point of sale for ERPNext"
app_email = "info@beverensoftware.com"
app_license = "mit"
# The app's own mark, square and self-contained: it lives with the app instead of being taken
# from whatever site happens to have a customer logo on it (`ROSE_LOGO.png` used to be used here,
# so the same code showed a different - and cropped - tile on every site). `?v=` busts the long
# asset cache; bump it whenever the artwork changes, since the file name does not.
app_icon_url = "/assets/klik_pos/images/beveren-mark.png?v=2"
app_icon_title = "Pharma POS"
app_icon_route = "/klik_pos"

# Apps
# ------------------

# required_apps = []

# Each item in the list will be shown as an app in the apps page
add_to_apps_screen = [
	{
		"name": "klik_pos",
		# The Apps screen draws this in a 54x54 box, stretched to fit, so it has to be square
		# artwork. The grid (`Desktop Icons` mode) prefers
		# `public/icons/desktop_icons/<style>/klik_pos.svg`, which ships the same mark.
		"logo": "/assets/klik_pos/images/beveren-mark.png?v=2",
		"title": "Pharma POS",
		"route": "/klik_pos",
	}
]


fixtures = [
	{
		"doctype": "Custom Field",
		"filters": [
			[
				"name",
				"in",
				(
					"POS Profile-custom_klik_pos_settings",
					"POS Profile-custom_business_type",
					"POS Profile-custom_pos_printformat",
					"POS Profile-custom_column_break_7pdsa",
					"POS Profile-custom_dispense_lot",
					"Sales Invoice-custom_roundoff_account",
					"Sales Invoice-custom_base_roundoff_amount",
					"Sales Invoice-custom_column_break_vtq6c",
					"Sales Invoice-custom_write_off_details",
					"Sales Invoice-custom_roundoff_amount",
					"Sales Invoice-custom_roundoff",
					"POS Profile-custom_allow_credit_sales",
					"POS Profile-custom_hide_expected_amount",
					"POS Profile-custom_allow_return",
					"POS Profile-custom_use_scanner_fully",
					"POS Profile-custom_whatsapp_template",
					"Sales Invoice-custom_pos_opening_entry",
					"POS Profile-custom_email_template",
					"POS Profile-custom_default_view",
					"POS Profile-custom_enable_whatsapp",
					"POS Profile-custom_enable_sms",
					"POS Profile-custom_scale_barcodes_start_with",
					"POS Profile-custom_ignore_write_off_on_partial_returns",
					"POS Profile-custom_allow_write_off",
					"POS Closing Entry-custom_sales_invoice",
					"POS Profile-custom_is_pharmacy",
					"POS Profile-custom_delivery_required",
					"Sales Invoice-custom_delivery",
					"Sales Invoice-custom_column_break_hnemi",
					"Sales Invoice-custom_delivery_personnel",
					"Sales Invoice-custom_delivery_personnel_name",
					"POS Profile-custom_pharmacy_default_uom",
					"Sales Invoice-custom_delivery_via",
					"Item Group-custom_non_returnable",
					"Sales Invoice-custom_medication_order",
					"Sales Invoice-custom_reference_no",
					"POS Profile-custom_allow_item_tax_template",
					"POS Profile-custom_allow_additional_amounts",
					"Sales Invoice-custom_remarks",
					"Sales Invoice-custom_remark",
					"Item-custom_is_additional_charges",
					"Item-custom_is_pharmacy_service",
					"POS Profile-custom_allow_duplicate_items_in_pos",
					"POS Profile-custom_autofetch_batchserial_",
					"Sales Invoice-custom_amount_to_be_covered",
					"Sales Invoice-custom_column_break_tbrxu",
					"Sales Invoice-custom_insurance",
					"POS Profile-custom_is_hospital_pharmacy",
					"Item-custom_is_pharmacy_service",
					"Sales Order-custom_is_pos",
					"POS Profile-custom_print_delivery_receipt",
					"Sales Order-custom_internal_employee_dispensing",
					"Sales Order-custom_pos_hold_data",
					"Sales Order Item-custom_dosage",
					"Sales Order Item-custom_dispensing_lot",
					"Sales Order Item-custom_batch",
					"Sales Invoice-custom_employee",
					"Sales Invoice-custom_internal_employee_dispensing",
					"Customer-custom_employee_name",
					"Customer-custom_employee",
					"POS Profile-custom_display_prescription_frequency",
					"Item-custom_allow_pos_sale",
					"POS Profile-custom_allow_service_sale",
					"Item Tax Template-custom_use_in_pos",
				),
			]
		],
	},
	{"doctype": "Delivery Channel", "filters": []},
]

doc_events = {
	"Sales Invoice": {
		"before_validate": [
			"klik_pos.api.sales_invoice.ensure_negative_payments_for_pos_return",
		],
		"validate": [
			# Serene BRD pharmacy controls
			"klik_pos.api.pharmacy_controls.validate_pharmacy_issue",  # PHA-036/039/055
			"klik_pos.api.pharmacy_controls.stamp_discount_authoriser",  # PHA-054
			"klik_pos.api.sales_invoice.enforce_zero_rate_for_free_items",
			"klik_pos.api.sales_invoice.set_base_roundoff_amount",
			"klik_pos.api.sales_invoice.set_grand_total_with_roundoff",
			"klik_pos.api.sales_invoice.set_total_taxes_for_item_template",
			"klik_pos.api.sales_invoice.validate_sales_invoice_return",
		],
		"on_submit": [
			"klik_pos.api.sales_invoice.finalize_paid_amount",
			"klik_pos.api.delivery_compensation.create_compensation_for_sales_invoice",
			# Serene BRD
			"klik_pos.api.serene_pharmacy_rules.create_pharmacy_patient_visit",  # PHA-058
			"klik_pos.api.serene_pharmacy_rules.advance_refill_schedule",  # PHA-112
		],
		# "before_save": [
		# 	"klik_pos.api.sales_invoice.sync_return_payments_before_save",
		# ],
	},
	"POS Opening Entry": {
		"validate": [
			"klik_pos.api.pos_entry.validate_opening_entry",
		],
	},
	# PHA-040 - unused ward medicine returns to pharmacy stock at discharge
	"Discharge": {
		"on_submit": [
			"klik_pos.api.serene_pharmacy_rules.return_active_medicines_on_discharge",
		],
	},
}

# PHA-112 - periodic (monthly) refill reminders
scheduler_events = {
	"daily": [
		"klik_pos.api.serene_pharmacy_rules.send_refill_reminders",
	],
}

override_doctype_class = {
	"Sales Invoice": "klik_pos.api.sales_invoice.CustomSalesInvoice",
}

# Migration hooks
before_migrate = ["klik_pos.setup.pos_opening_entry_links.ensure_pos_opening_entry_links"]

# Custom fields that link to the optional Healthcare app are created from code,
# and dropped when that app is absent, instead of being fixtures: a fixture may
# reference a DocType that is not installed, and Frappe then refuses every later
# Custom Field created on the same DocType (which breaks ERPNext's own setup).
# See klik_pos/setup/healthcare_link_fields.py. `after_install` covers
# `bench install-app`, `after_migrate` covers `bench migrate` and doubles as the
# repair path for sites that already carry such a field.
after_install = [
	"klik_pos.setup.healthcare_link_fields.ensure_healthcare_link_fields",
	"klik_pos.setup.desktop_icon.sync_klik_pos_desktop_icon",
]
after_migrate = [
	"klik_pos.setup.healthcare_link_fields.ensure_healthcare_link_fields",
	# See klik_pos/setup/desktop_icon.py: the app icon reaches the desk through two paths, and the
	# `Desktop Icons` one is a row that is only ever seeded once, at install time.
	"klik_pos.setup.desktop_icon.sync_klik_pos_desktop_icon",
]

# Includes in <head>
# ------------------

# include js, css files in header of desk.html
# app_include_css = "/assets/klik_pos/css/klik_pos.css"
# app_include_js = "/assets/klik_pos/js/klik_pos.js"

# include js, css files in header of web template
# web_include_css = "/assets/klik_pos/css/klik_pos.css"
# web_include_js = "/assets/klik_pos/js/klik_pos.js"

# include custom scss in every website theme (without file extension ".scss")
# website_theme_scss = "klik_pos/public/scss/website"

# include js, css files in header of web form
# webform_include_js = {"doctype": "public/js/doctype.js"}
# webform_include_css = {"doctype": "public/css/doctype.css"}

# include js in page
# page_js = {"page" : "public/js/file.js"}

# include js in doctype views
doctype_js = {"Sales Invoice": "public/js/sales_invoice.js"}
# Add a button to Company to create random customers (client-side will call the whitelisted method)
doctype_js.update({"Company": "public/js/company.js"})
doctype_js.update({"POS Profile": "public/js/pos_profile.js"})
# doctype_list_js = {"doctype" : "public/js/doctype_list.js"}
# doctype_tree_js = {"doctype" : "public/js/doctype_tree.js"}
# doctype_calendar_js = {"doctype" : "public/js/doctype_calendar.js"}

# Svg Icons
# ------------------
# include app icons in desk
# app_include_icons = "klik_pos/public/icons.svg"

# Home Pages
# ----------

# application home page (will override Website Settings)
# home_page = "login"

# website user home page (by Role)
# role_home_page = {
# 	"Role": "home_page"
# }

# Generators
# ----------

# automatically create page for each record of this doctype
# website_generators = ["Web Page"]

# Jinja
# ----------

# add methods and filters to jinja environment
# jinja = {
# 	"methods": "klik_pos.utils.jinja_methods",
# 	"filters": "klik_pos.utils.jinja_filters"
# }

# Installation
# ------------

# before_install = "klik_pos.install.before_install"
# after_install = "klik_pos.install.after_install"

# Uninstallation
# ------------

# before_uninstall = "klik_pos.uninstall.before_uninstall"
# after_uninstall = "klik_pos.uninstall.after_uninstall"

# Integration Setup
# ------------------
# To set up dependencies/integrations with other apps
# Name of the app being installed is passed as an argument

# before_app_install = "klik_pos.utils.before_app_install"
# after_app_install = "klik_pos.utils.after_app_install"

# Integration Cleanup
# -------------------
# To clean up dependencies/integrations with other apps
# Name of the app being uninstalled is passed as an argument

# before_app_uninstall = "klik_pos.utils.before_app_uninstall"
# after_app_uninstall = "klik_pos.utils.after_app_uninstall"

# Desk Notifications
# ------------------
# See frappe.core.notifications.get_notification_config

# notification_config = "klik_pos.notifications.get_notification_config"

# Permissions
# -----------
# Permissions evaluated in scripted ways

# permission_query_conditions = {
# 	"Event": "frappe.desk.doctype.event.event.get_permission_query_conditions",
# }
#
# has_permission = {
# 	"Event": "frappe.desk.doctype.event.event.has_permission",
# }

# DocType Class
# ---------------
# Override standard doctype classes

# override_doctype_class = {
# 	"ToDo": "custom_app.overrides.CustomToDo"
# }

# Document Events
# ---------------
# Hook on document methods and events

# doc_events = {
# 	"*": {
# 		"on_update": "method",
# 		"on_cancel": "method",
# 		"on_trash": "method"
# 	}
# }

# Scheduled Tasks
# ---------------

# scheduler_events = {
# 	"all": [
# 		"klik_pos.tasks.all"
# 	],
# 	"daily": [
# 		"klik_pos.tasks.daily"
# 	],
# 	"hourly": [
# 		"klik_pos.tasks.hourly"
# 	],
# 	"weekly": [
# 		"klik_pos.tasks.weekly"
# 	],
# 	"monthly": [
# 		"klik_pos.tasks.monthly"
# 	],
# }

# Testing
# -------

# before_tests = "klik_pos.install.before_tests"

# Overriding Methods
# ------------------------------
#
# override_whitelisted_methods = {
# 	"frappe.desk.doctype.event.event.get_events": "klik_pos.event.get_events"
# }
#
# each overriding function accepts a `data` argument;
# generated from the base implementation of the doctype dashboard,
# along with any modifications made in other Frappe apps
# override_doctype_dashboards = {
# 	"Task": "klik_pos.task.get_dashboard_data"
# }

# exempt linked doctypes from being automatically cancelled
#
# auto_cancel_exempted_doctypes = ["Auto Repeat"]

# Ignore links to specified DocTypes when deleting documents
# -----------------------------------------------------------

# ignore_links_on_delete = ["Communication", "ToDo"]

# Request Events
# ----------------
# before_request = ["klik_pos.utils.before_request"]
# after_request = ["klik_pos.utils.after_request"]

# Job Events
# ----------
# before_job = ["klik_pos.utils.before_job"]
# after_job = ["klik_pos.utils.after_job"]

# User Data Protection
# --------------------

# user_data_fields = [
# 	{
# 		"doctype": "{doctype_1}",
# 		"filter_by": "{filter_by}",
# 		"redact_fields": ["{field_1}", "{field_2}"],
# 		"partial": 1,
# 	},
# 	{
# 		"doctype": "{doctype_2}",
# 		"filter_by": "{filter_by}",
# 		"partial": 1,
# 	},
# 	{
# 		"doctype": "{doctype_3}",
# 		"strict": False,
# 	},
# 	{
# 		"doctype": "{doctype_4}"
# 	}
# ]

# Authentication and authorization
# --------------------------------

# auth_hooks = [
# 	"klik_pos.auth.validate"
# ]

# Automatically update python controller files with type annotations for this app.
# export_python_type_annotations = True

# default_log_clearing_doctypes = {
# 	"Logging DocType Name": 30  # days to retain logs
# }
# Test


website_route_rules = [
	{"from_route": "/klik_pos/<path:app_path>", "to_route": "klik_spa"},
	{"from_route": "/klik_pos", "to_route": "klik_spa"},
]

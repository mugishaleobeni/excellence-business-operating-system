from flask import Flask
from app.routes.auth import auth_bp
from app.routes.backups import backups_bp
from app.routes.branches import branches_bp
from app.routes.commitments import commitments_bp
from app.routes.health import health_bp
from app.routes.integrations import integrations_bp
from app.routes.shifts import shifts_bp
from app.routes.storage import storage_bp
from app.routes.super_admin import super_admin_bp
from app.routes.tax import tax_bp
from app.routes.tools import tools_bp
from app.routes.training import training_bp
from app.routes.transactions import transactions_bp
from app.routes.urubutopay_webhooks import urubutopay_webhooks_bp
from app.routes.whatsapp import whatsapp_bp
from app.routes.workspaces import workspaces_bp


def register_blueprints(app: Flask) -> None:
    """Register all modular Flask Blueprints on the application instance."""
    app.register_blueprint(health_bp)
    app.register_blueprint(storage_bp)
    app.register_blueprint(auth_bp)
    app.register_blueprint(workspaces_bp)
    app.register_blueprint(transactions_bp)
    app.register_blueprint(super_admin_bp)
    app.register_blueprint(tools_bp)
    app.register_blueprint(integrations_bp)
    app.register_blueprint(whatsapp_bp)
    app.register_blueprint(urubutopay_webhooks_bp)
    app.register_blueprint(branches_bp)
    app.register_blueprint(tax_bp)
    app.register_blueprint(training_bp)
    app.register_blueprint(shifts_bp)
    app.register_blueprint(commitments_bp)
    app.register_blueprint(backups_bp)


__all__ = [
    "auth_bp",
    "branches_bp",
    "health_bp",
    "integrations_bp",
    "register_blueprints",
    "storage_bp",
    "super_admin_bp",
    "tools_bp",
    "transactions_bp",
    "whatsapp_bp",
    "workspaces_bp",
]


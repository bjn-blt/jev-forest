"""Development ASGI entry point; desktop imports the side-effect-free factory instead."""

from app.factory import create_app

app = create_app()

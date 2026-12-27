# Project Technology Stack

This file records the approved technology stack for the Movie Recommendation System. Keep project implementation and future planning within these choices unless the project owner changes this decision.

## Frontend

- HTML
- CSS
- Tailwind CSS
- JavaScript
- React.js as the primary frontend framework

## Backend

- Python
- Django

## Database

- MongoDB (`django-mongodb-backend`) for accounts, sessions, scoped admin records, watchlists, and account-scoped movie activity

For production, configure Django against a durable MongoDB deployment (e.g., Atlas or managed replica set) before relying on account activity across restarts or multiple application instances. Legacy SQLite files in older local setups are not used by the active configuration.

## Machine learning

- Machine-learning models implemented in Python
- Python libraries needed for the project’s machine-learning and data-processing work

No other programming languages, frontend frameworks, backend frameworks, or databases are part of the project stack.

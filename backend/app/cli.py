import argparse

from app.core.database import SessionLocal
from app.services.demo import reset_demo, seed_demo


def main() -> None:
    parser = argparse.ArgumentParser(prefix_chars="-", description="MONARCH maintenance commands")
    parser.add_argument("command", choices=["seed-demo", "reset-demo"])
    args = parser.parse_args()
    db = SessionLocal()
    try:
        if args.command == "seed-demo":
            user = seed_demo(db)
            print(f"Sample data created for {user.email}. Password: sample-password-2026")
        else:
            reset_demo(db)
            print("Sample data removed. Real user data was not touched.")
    finally:
        db.close()


if __name__ == "__main__":
    main()

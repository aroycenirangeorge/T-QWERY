class AppError(Exception):
    """A problem the user should see, with the HTTP status that describes it."""

    def __init__(self, status_code: int, detail: str) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail

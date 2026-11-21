"""Run with python -m app.check_plaid from the backend folder."""

from app.plaid_sandbox import PlaidSandboxError, create_sandbox_client, plaid_post


def main() -> int:
    try:
        with create_sandbox_client() as client:
            data = plaid_post(
                client, '/institutions/get_by_id',
                {'institution_id': 'ins_109508', 'country_codes': ['US']},
            )
    except PlaidSandboxError as error:
        print(error)
        return 1

    try:
        institution = data['institution']
        if institution['institution_id'] != 'ins_109508':
            raise ValueError('Unexpected institution.')
    except (ValueError, KeyError, TypeError):
        print('Plaid returned an unexpected response. Please try again.')
        return 1

    print('Plaid Sandbox connection successful.')
    print('Test institution verified: First Platypus Bank.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())

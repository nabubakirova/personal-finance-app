alter table public.accounts
  add column statement_closing_date date,
  add constraint accounts_statement_closing_date_check
    check (
      statement_closing_date is null or (
        kind = 'credit_card'
        and owner_profile_id is not null
        and statement_closing_date between date '0001-01-01' and date '9999-12-31'
      )
    );

grant update (statement_closing_date) on public.accounts to authenticated;

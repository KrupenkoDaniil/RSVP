from allauth.account.adapter import DefaultAccountAdapter


class AccountAdapter(DefaultAccountAdapter):
    def is_login_by_code_required(self, login):
        # Signup already proves email ownership in the email verification stage.
        return not login.signup and super().is_login_by_code_required(login)

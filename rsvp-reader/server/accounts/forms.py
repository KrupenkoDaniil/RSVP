from django import forms


class SignupForm(forms.Form):
    first_name = forms.CharField(max_length=100, required=False)

    def signup(self, request, user):
        # The account adapter saves first_name with the user.
        pass

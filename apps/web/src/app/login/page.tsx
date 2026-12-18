"use client";

import { useState } from "react";

import SignInForm from "@/components/sign-in-form";
import SignUpForm from "@/components/sign-up-form";

export default function LoginPage() {
  const [showSignIn, setShowSignIn] = useState(false);

  const handleSwitchToSignUp = () => {
    setShowSignIn(false);
  };

  const handleSwitchToSignIn = () => {
    setShowSignIn(true);
  };

  return showSignIn ? (
    <SignInForm onSwitchToSignUp={handleSwitchToSignUp} />
  ) : (
    <SignUpForm onSwitchToSignIn={handleSwitchToSignIn} />
  );
}

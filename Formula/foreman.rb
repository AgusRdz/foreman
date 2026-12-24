# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.7"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.7/foreman-darwin-arm64.tar.gz"
      sha256 "6022630ec1b330adbefa88b74132db3f969dae88bd213ca69ba0d5dd07960cfa"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.7/foreman-darwin-x64.tar.gz"
      sha256 "60024591f8a9dbbfe9dfd607d7c92fb370c3207e6efacd6a36a7c95b718e211d"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.7/foreman-linux-arm64.tar.gz"
      sha256 "b6222bdaff0c1e84a729fe03fd5cc92b7dc551c4cc8200ddc915c7497e764ee3"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.7/foreman-linux-x64.tar.gz"
      sha256 "fe86714e0f298280d72969a0ff44846d2691bc7055fa20ce08a9c5c2d8a8ae44"
    end
  end

  def install
    libexec.install Dir["*"]
    bin.install_symlink libexec/"foreman"
  end

  def caveats
    <<~EOS
      To finish, add foreman's hooks to Claude Code and start it at every logon:
        foreman install-hooks
        foreman install-autostart
      Then open http://127.0.0.1:7430. Homebrew updates it: brew upgrade agusrdz/foreman/foreman
    EOS
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/foreman version")
  end
end

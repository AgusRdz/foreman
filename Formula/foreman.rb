# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.13"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.13/foreman-darwin-arm64.tar.gz"
      sha256 "3c56a2693cd82fed24f086d676018bdd45f1e8f61eb1af062f0c7cb37e726325"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.13/foreman-darwin-x64.tar.gz"
      sha256 "294c3fb8548d8e4bf7975c08218755682009955b03bf29a566774a2cea46de9a"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.13/foreman-linux-arm64.tar.gz"
      sha256 "38ce968c9d7a74fcb5a405bb17e576f577b3a1b64a8a3c6765509951f0bd6fae"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.13/foreman-linux-x64.tar.gz"
      sha256 "d12978a19afd162273822ae53856fb56e9cf73e656627a9f951252b0b33a1324"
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

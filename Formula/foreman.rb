# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.34"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.34/foreman-darwin-arm64.tar.gz"
      sha256 "b5d4343358940eb859ee64c9b8d40deadb4cdcc66df02bf179eed28ccd959155"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.34/foreman-darwin-x64.tar.gz"
      sha256 "f9b47f3bac5d0a6a9acf67b608f9921ea75361617a79a2a5e07bb78d44e28df4"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.34/foreman-linux-arm64.tar.gz"
      sha256 "a5169acb5e9d67d4f2bd411692c8550a42d4b8cb682bf3c82c120e660f549119"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.34/foreman-linux-x64.tar.gz"
      sha256 "818661195f39cabfbb48541efb75fb4c49e212a0c6983bf15c9c389b179084b6"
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

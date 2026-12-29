# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.42"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.42/foreman-darwin-arm64.tar.gz"
      sha256 "07f1cf9456279f3ae8489811ee64ef37d679d4efb7b97baa1f8953ef05d3cc71"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.42/foreman-darwin-x64.tar.gz"
      sha256 "1dc7d715a82d99fc054db06b20b86aaed6336d73a8edf1600a48941f3aaccd0d"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.42/foreman-linux-arm64.tar.gz"
      sha256 "57f36cc7004f1bf98875069c378e770b2fe8482094055719be636c7d5e71fb4d"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.42/foreman-linux-x64.tar.gz"
      sha256 "c4b6d4a42972303b297925efaa237fdcba04453e9af63df8a06eeadfdfbef52f"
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

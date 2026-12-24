# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.8"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.8/foreman-darwin-arm64.tar.gz"
      sha256 "31bad6a266b2ad633658786e7213b179508f5814826fcc2085a92a883dd3ab9a"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.8/foreman-darwin-x64.tar.gz"
      sha256 "bbdf4d1c297eabf6603417ab643245a245a00b2e79aec944ec36e453fed62c2f"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.8/foreman-linux-arm64.tar.gz"
      sha256 "7352b6ed3edb0323ee1ab76e96da5d28176d00605ef31c3cc905caf2adb79781"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.8/foreman-linux-x64.tar.gz"
      sha256 "299570a49c3152cbcca00aa9c8c0e3c16e0c2ece98c6f41db76f0252de009701"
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

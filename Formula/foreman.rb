# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.20"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.20/foreman-darwin-arm64.tar.gz"
      sha256 "e50ea59ccbbc821c00afb8020f590be4768feecab0c88625d1d73a1225954319"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.20/foreman-darwin-x64.tar.gz"
      sha256 "a84be2954a0ec1a2ff28e18e9565e95230f330ecf50e8de31f3236fec354e325"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.20/foreman-linux-arm64.tar.gz"
      sha256 "7c69bcb2b603161d54e219e0cdd9ba1fd65ca691171f28d56957d1de6728ac3d"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.20/foreman-linux-x64.tar.gz"
      sha256 "b4ab0939665b3d75100782551a86418ebb7813a51b049fbcfba1288756ffd5df"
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
